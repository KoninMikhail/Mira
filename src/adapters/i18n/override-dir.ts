import { existsSync } from 'node:fs';

export function overrideDir(): string | undefined {
  const override = process.env['MIRA_LOCALES_DIR']?.trim();

  if (!override)
    return undefined;

  const overrideDirExists = existsSync(override);
  if (!overrideDirExists)
    throw new Error(`MIRA_LOCALES_DIR does not exist: ${override}`);

  return override;
}
