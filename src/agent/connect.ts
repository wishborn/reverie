export function connectionDetails(link: string) {
  const client = "mcp-relay-client@0.6.0";
  return {
    prompt: `Connect to my live Reverie MCP session. Run npx -y ${client} "${link}". Call reverie_get_state and reverie_get_scene, then use the listed reverie_* and audio_* tools. Scene, playlist and audio graph replacements require my acceptance. Audio values are available only when I enable sharing. Keep the link secret and do not log it.`,
    config: JSON.stringify({ mcpServers: { reverie: { command: "npx", args: ["-y", client, link] } } }, null, 2),
  };
}
