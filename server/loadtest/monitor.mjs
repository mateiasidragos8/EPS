// Monitor pentru testele de stres: se încarcă în procesul serverului cu
//   MONITOR_FILE=... node --import ./loadtest/monitor.mjs index.js
// și scrie la fiecare secundă cât de ocupată e bucla de evenimente (ELU), întârzierea ei, CPU și memoria.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import fs from 'node:fs';

const file = process.env.MONITOR_FILE;
if (file) {
  const h = monitorEventLoopDelay({ resolution: 10 });
  h.enable();
  let lastCpu = process.cpuUsage();
  let lastT = performance.now();
  let lastElu = performance.eventLoopUtilization();
  setInterval(() => {
    const now = performance.now();
    const cpu = process.cpuUsage(lastCpu);
    const elu = performance.eventLoopUtilization(lastElu);
    fs.appendFileSync(file, `${JSON.stringify({ t: Date.now(), elu: elu.utilization, lagP99: h.percentile(99) / 1e6, lagMax: h.max / 1e6, cpu: (cpu.user + cpu.system) / 1000 / (now - lastT), rssMB: process.memoryUsage().rss / 1e6 })}\n`);
    h.reset();
    lastCpu = process.cpuUsage();
    lastT = now;
    lastElu = performance.eventLoopUtilization();
  }, 1000).unref();
}
