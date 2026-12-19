/** Substitute `{{key}}` placeholders. An unknown key becomes an empty string. */
export function renderTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replaceAll(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, key: string) => {
    const value = values[key];
    return value ?? '';
  });
}
