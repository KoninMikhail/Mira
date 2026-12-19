export type AnthropicBlockFixture =
  | { type: 'text'; text: string; citations?: null }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'thinking'; thinking: string; signature: string };
