import { SourceEvents, type Signals } from "./SignalSource";
export class SilentSource extends SourceEvents {
  read(): Readonly<Signals> { return this.signals; }
  dispose() { this.clearListeners(); }
}
