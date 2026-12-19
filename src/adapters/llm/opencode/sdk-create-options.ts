export function sdkCreateOptions(configDir: string): {
  config: { directory: string; project: false; claude: false };
  instructions: { claude: false };
  fs: { filewatcher: false };
} {
  return {
    config: { directory: configDir, project: false, claude: false },
    instructions: { claude: false },
    fs: { filewatcher: false },
  };
}
