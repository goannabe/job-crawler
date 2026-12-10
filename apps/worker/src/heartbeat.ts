import { writeFile } from "node:fs/promises";
export const HEARTBEAT_FILE = "/tmp/ujc-worker-heartbeat";

export interface HeartbeatDeps {
  file: string;
  check: () => Promise<unknown>;
  log: (msg: string) => void;
}

export async function beat(deps: HeartbeatDeps): Promise<boolean> {
  try {
    await deps.check();
    await writeFile(deps.file, String(Date.now()));
    return true;
  } catch (err) {
    deps.log(`heartbeat skipped: ${(err as Error).message}`);
    return false;
  }
}

export function startHeartbeat(deps: HeartbeatDeps, intervalMs: number): () => void {
  void beat(deps);
  const timer = setInterval(() => void beat(deps), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
