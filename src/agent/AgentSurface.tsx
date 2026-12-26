import { useState } from "react";
import { AgentPanel, buildShareUrl, ShareControls } from "@particle-academy/agent-integrations";
import { Button, Input } from "@particle-academy/react-fancy";
import type { useAgentSession } from "./useAgentSession";

export function AgentSurface({ agent }: { agent: ReturnType<typeof useAgentSession> }) {
  const [copyStatus, setCopyStatus] = useState("");
  const base = `${location.origin}${location.pathname}`;
  const prompt = agent.session ? `Connect to my live Reverie MCP session. Run npx -y mcp-relay-client@0.5.1 "${buildShareUrl(agent.session, base)}". Call reverie_get_state and reverie_get_scene, then use the listed reverie_* and audio_* tools. Scene, playlist and audio graph replacements require my acceptance. Audio values are available only when I enable sharing. Keep the link secret and do not log it.` : "";
  return <section aria-label="Agent sharing">
    <h2>Share with your agent</h2>
    <p className="hint">Your agent can change the visualizer. Keep the link private; stop sharing to disconnect it. Audio measurements are shared only when you turn on “Let my agent hear.”</p>
    <ShareControls session={agent.session} onStart={() => void agent.start()} onStop={agent.stop} status={agent.status} agentConnected={agent.connected} activity={agent.activity} shareBaseUrl={base} />
    {!agent.session && agent.busy && <Button onClick={agent.stop}>Cancel starting</Button>}
    {agent.session && !agent.connected && <><p className="hint">Use the Reverie prompt below: it pins a client that understands the private link and names the tools available here.</p><Input label="Reverie agent prompt" value={prompt} readOnly /><Button onClick={() => { void navigator.clipboard.writeText(prompt).then(() => setCopyStatus("Prompt copied"), () => setCopyStatus("Select and copy the prompt above")); }}>Copy Reverie prompt</Button>{copyStatus && <p role="status" className="hint">{copyStatus}</p>}</>}
    <p role="status" className="hint">{agent.status}</p>
    {agent.pending && <div className="safe-confirm" role="region" aria-label="Agent proposal"><p>Your agent proposes: {agent.pending.label}</p><Button disabled={agent.busy} onClick={() => void agent.accept()}>Accept proposal</Button><Button disabled={agent.busy} onClick={agent.reject}>Reject proposal</Button></div>}
    {agent.audioPending && <div className="safe-confirm" role="region" aria-label="Audio graph proposal"><p>Your agent proposes an audio modulation graph. Outputs name the scene controls it will change.</p><pre className="audio-graph-preview">{JSON.stringify(agent.audioPending.graph, null, 2)}</pre><Button disabled={agent.busy} onClick={agent.acceptAudio}>Accept audio graph</Button><Button disabled={agent.busy} onClick={agent.rejectAudio}>Reject audio graph</Button></div>}
    {agent.session && <><Button onClick={() => void agent.undo()}>Undo agent action</Button><AgentPanel agent={{ name: "Your agent", color: "#b8a4ff" }} activity={agent.activity} /></>}
  </section>;
}
