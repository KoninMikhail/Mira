/**
 * Maps a model slug onto a short family name for ChatOps status copy.
 * Unknown slugs return undefined so the caller can fall back to a generic word.
 */
export function modelFamilyLabel(model: string): string | undefined {
  const value = model.trim().toLowerCase();
  if (value.length === 0)
    return undefined;
  if (value.includes('claude'))
    return 'Claude';
  if (value.includes('deepseek'))
    return 'Deepseek';
  if (value.includes('grok'))
    return 'Grok';
  if (value.includes('gemini'))
    return 'Gemini';
  if (value.includes('qwen'))
    return 'Qwen';
  if (value.includes('llama'))
    return 'Llama';
  const gpt = value.includes('gpt');
  const openai = value.includes('openai');
  if (gpt || openai)
    return 'GPT';
  return undefined;
}
