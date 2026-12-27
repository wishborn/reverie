import { useState } from "react";
import { AgentPanel, buildShareUrl, ShareControls } from "@particle-academy/agent-integrations";
import { Button, Input } from "@particle-academy/react-fancy";
import type { useAgentSession } from "./useAgentSession";
import { connectionDetails } from "./connect";

export function AgentSurface({ agent }: { agent: ReturnType<typeof useAgentSession> }) {
  const [copyStatus, setCopyStatus] = useState("");
  const base = `${location.origin}${location.pathname}`;
  const link = agent.session ? buildShareUrl(agent.session, base) : "";
  const details = link ? connectionDetails(link) : null;
  const copy = async (value: string) => { try { await navigator.clipboard.writeText(value); setCopyStatus("Copied"); } catch { setCopyStatus("Select and copy the text above"); } };
  return <section aria-label="Agent sharing">
    <h2>Share with your agent</h2>
    <p className="hint">Your agent can change the visualizer. Keep the link private; stop sharing to disconnect it. Audio measurements are shared only when you turn on “Let my agent hear.”</p>
    {!agent.session ? <ShareControls session={null} onStart={() => void agent.start()} onStop={agent.stop} /> : <>
      <p role="status">{agent.connected ? "Agent connected" : "Sharing"}</p>
      <Button onClick={agent.stop}>Stop sharing</Button>
      <Input label="Reverie agent prompt" value={details!.prompt} readOnly />
      <Button onClick={() => void copy(details!.prompt)}>Copy Reverie prompt</Button>
      <Input label="Private session link" value={link} readOnly />
      <Button onClick={() => void copy(link)}>Copy session link</Button>
      <label className="agent-config">MCP server configuration<textarea readOnly value={details!.config} rows={7} /></label>
      <Button onClick={() => void copy(details!.config)}>Copy MCP configuration</Button>
      {copyStatus && <p role="status" className="hint">{copyStatus}</p>}
    </>}
    {!agent.session && agent.busy && <Button onClick={agent.stop}>Cancel starting</Button>}
    <p role="status" className="hint">{agent.status}</p>
    {agent.pending && <div className="safe-confirm" role="region" aria-label="Agent proposal"><p>Your agent proposes: {agent.pending.label}</p><Button disabled={agent.busy} onClick={() => void agent.accept()}>Accept proposal</Button><Button disabled={agent.busy} onClick={agent.reject}>Reject proposal</Button></div>}
    {agent.audioPending && <div className="safe-confirm" role="region" aria-label="Audio graph proposal"><p>Your agent proposes an audio modulation graph. Outputs name the scene controls it will change.</p><pre className="audio-graph-preview">{JSON.stringify(agent.audioPending.graph, null, 2)}</pre><Button disabled={agent.busy} onClick={agent.acceptAudio}>Accept audio graph</Button><Button disabled={agent.busy} onClick={agent.rejectAudio}>Reject audio graph</Button></div>}
    {agent.session && <><Button onClick={() => void agent.undo()}>Undo agent action</Button><AgentPanel agent={{ name: "Your agent", color: "#b8a4ff" }} activity={agent.activity} /></>}
  </section>;
}
