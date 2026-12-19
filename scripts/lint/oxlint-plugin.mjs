import path from 'node:path';

const runtimeForbidden = new Set([
  'core',
  'worker-adapter',
  'tools-adapter',
  'adapter',
  'worker-config',
  'config',
  'worker-entry',
  'entry',
  'observability',
  'other',
]);

const outsideRuntimeForbidden = new Set(['worker', 'worker-entry']);

const FORBIDDEN = {
  contracts: new Set([
    'worker',
    'worker-ports',
    'core',
    'worker-adapter',
    'tools-adapter',
    'adapter',
    'worker-config',
    'config',
    'worker-entry',
    'entry',
    'observability',
    'other',
  ]),
  worker: runtimeForbidden,
  'worker-ports': runtimeForbidden,
  core: new Set([
    'worker',
    'worker-ports',
    'worker-entry',
    'worker-adapter',
    'adapter',
    'tools-adapter',
  ]),
  'worker-adapter': new Set(['core', 'worker', 'worker-config', 'config', 'worker-entry', 'entry']),
  adapter: outsideRuntimeForbidden,
  'tools-adapter': outsideRuntimeForbidden,
  'worker-config': new Set([
    'core',
    'worker',
    'worker-adapter',
    'tools-adapter',
    'adapter',
    'config',
    'worker-entry',
    'entry',
    'observability',
  ]),
  'worker-entry': new Set(['core']),
  // `shared` sits under every layer and must not import back into src/.
  shared: new Set([
    'contracts',
    'worker',
    'worker-ports',
    'core',
    'worker-adapter',
    'tools-adapter',
    'adapter',
    'worker-config',
    'config',
    'worker-entry',
    'entry',
    'observability',
    'other',
  ]),
};

/** Bare specifiers core must not import. Model SDKs and process spawning stay in the worker. */
const CORE_BARE_FORBIDDEN = new Set([
  'node:child_process',
  'child_process',
  'openai',
  '@anthropic-ai/sdk',
  '@cursor/sdk',
  '@opencode/sdk',
]);

function layerOf(absolutePath) {
  const posix = absolutePath.replaceAll('\\', '/');
  const index = posix.lastIndexOf('/src/');
  if (index === -1)
    return;
  const parts = posix.slice(index + 5).split('/');
  const [root, child] = parts;
  if (root === 'contracts')
    return 'contracts';
  if (root === 'worker')
    return child === 'ports'
      ? 'worker-ports'
      : 'worker';
  if (root === 'core')
    return 'core';
  if (root === 'adapters') {
    if (['llm', 'workspace', 'harness'].includes(child))
      return 'worker-adapter';
    if (child === 'tools')
      return 'tools-adapter';
    return 'adapter';
  }
  if (root === 'config')
    return child === 'worker.ts'
      ? 'worker-config'
      : 'config';
  if (root === 'entrypoints')
    return child === 'worker'
      ? 'worker-entry'
      : 'entry';
  if (root === 'observability')
    return 'observability';
  if (root === 'shared')
    return 'shared';
  return 'other';
}

function resolveImport(source, identifier) {
  for (let scope = source.getScope(identifier); scope; scope = scope.upper) {
    const binding = scope.set.get(identifier.name);
    if (!binding)
      continue;

    const [definition] = binding.defs;
    if (definition?.type !== 'ImportBinding')
      return;
    if (!['node:fs', 'fs'].includes(definition.parent.source.value))
      return;
    return definition.node;
  }
}

function isExistsSyncCall(source, node) {
  if (node.type !== 'CallExpression')
    return false;
  const { callee } = node;
  if (callee.type === 'Identifier') {
    const specifier = resolveImport(source, callee);
    return specifier?.type === 'ImportSpecifier' && specifier.imported.name === 'existsSync';
  }
  if (callee.type !== 'MemberExpression' || callee.computed)
    return false;
  if (callee.object.type !== 'Identifier' || callee.property.name !== 'existsSync')
    return false;

  const specifier = resolveImport(source, callee.object);
  return (
    specifier?.type === 'ImportNamespaceSpecifier' || specifier?.type === 'ImportDefaultSpecifier'
  );
}

function enclosingIfTest(node) {
  for (let child = node; child.parent; child = child.parent) {
    const parent = child.parent;
    if (parent.type === 'IfStatement')
      return parent.test === child
        ? parent
        : undefined;
    const isBoundary = parent.type.endsWith('Statement') || parent.type.includes('Function');
    if (isBoundary)
      return;
  }
}

export default {
  meta: { name: 'mira' },
  rules: {
    'hoist-if-calls': {
      meta: {
        type: 'suggestion',
        schema: [],
        messages: {
          hoist:
            'Name this if condition: it contains {{calls}} calls, including {{methods}} method calls.',
        },
      },
      create({ report }) {
        const counts = new WeakMap();
        return {
          CallExpression(node) {
            const statement = enclosingIfTest(node);
            if (!statement)
              return;

            const count = counts.get(statement) ?? { calls: 0, methods: 0 };
            count.calls++;
            if (node.callee.type === 'MemberExpression')
              count.methods++;
            counts.set(statement, count);
          },
          'IfStatement:exit'(node) {
            const count = counts.get(node);
            if (!count || count.calls < 2)
              return;
            report({ node: node.test, messageId: 'hoist', data: count });
          },
        };
      },
    },
    'layer-boundaries': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          layer:
            'Layer "{{from}}" must not import "{{to}}" ({{specifier}}). See .planning/workstreams/worker/INTERFACES.md §1.',
          bare: 'src/contracts may import only node: built-ins ({{specifier}}).',
          sharedBare: 'src/shared may import only node: built-ins and es-toolkit ({{specifier}}).',
        },
      },
      create(context) {
        const filename = context.filename;
        const from = layerOf(filename);
        if (!from)
          return {};
        const check = (node, specifier) => {
          if (typeof specifier !== 'string')
            return;
          if (!specifier.startsWith('.')) {
            if (from === 'contracts' && !specifier.startsWith('node:'))
              context.report({ node, messageId: 'bare', data: { specifier } });
            const sharedBareForbidden =
              from === 'shared' && specifier !== 'es-toolkit' && !specifier.startsWith('node:');
            if (sharedBareForbidden)
              context.report({ node, messageId: 'sharedBare', data: { specifier } });
            if (from === 'core' && CORE_BARE_FORBIDDEN.has(specifier))
              context.report({
                node,
                messageId: 'layer',
                data: { from, to: specifier, specifier },
              });
            return;
          }
          const target = layerOf(path.resolve(path.dirname(filename), specifier));
          if (!target)
            return;
          if (!FORBIDDEN[from]?.has(target))
            return;
          context.report({ node, messageId: 'layer', data: { from, to: target, specifier } });
        };
        return {
          ImportDeclaration(node) {
            check(node, node.source.value);
          },
          ExportNamedDeclaration(node) {
            if (node.source)
              check(node, node.source.value);
          },
          ExportAllDeclaration(node) {
            check(node, node.source.value);
          },
          ImportExpression(node) {
            if (node.source.type === 'Literal' && typeof node.source.value === 'string')
              check(node, node.source.value);
          },
        };
      },
    },
    'hoist-exists-sync': {
      meta: {
        type: 'suggestion',
        schema: [],
        messages: { hoist: 'Assign the filesystem check to a named variable before the if.' },
      },
      create({ sourceCode, report }) {
        return {
          IfStatement({ test }) {
            const call =
              test.type === 'UnaryExpression' && test.operator === '!'
                ? test.argument
                : test;
            if (isExistsSyncCall(sourceCode, call))
              report({ node: call, messageId: 'hoist' });
          },
        };
      },
    },
  },
};
