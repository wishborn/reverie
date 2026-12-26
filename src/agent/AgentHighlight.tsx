import { useEffect, useState, type RefObject } from "react";
import { AgentActivityHighlight, type AgentActivityEvent } from "@particle-academy/agent-integrations";

export function AgentHighlight({ event, container }: { event: AgentActivityEvent | null; container: RefObject<HTMLElement | null> }) {
  const [bounds, setBounds] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  useEffect(() => {
    if (!event || !container.current) { setBounds(null); return; }
    const elements = Array.from(document.querySelectorAll<HTMLElement>("[data-agent-target]"));
    const target = elements.find(el => el.dataset.agentTarget === event.target.elementId && el.getClientRects().length)
      ?? container.current.querySelector<HTMLElement>(".controls-trigger:not([hidden])")
      ?? container.current.querySelector<HTMLElement>(".stage");
    if (!target) { setBounds(null); return; }
    const rect = target.getBoundingClientRect(), root = container.current.getBoundingClientRect();
    setBounds({ x: rect.left - root.left, y: rect.top - root.top, width: rect.width, height: rect.height });
  }, [event, container]);
  return bounds && event ? <AgentActivityHighlight {...bounds} pulseKey={event.timestamp} color="#b8a4ff" className="agent-highlight" /> : null;
}
