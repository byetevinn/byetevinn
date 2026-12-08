import { RoadmapConfigSchema, type RoadmapConfig, type RoadmapItem } from './schema.js';

export interface RoadmapSummary {
  totalDeliveries: number;
  doneDeliveries: number;
  totalPoints: number;
  donePoints: number;
  remainingPoints: number;
  percent: number;
  subIssuesCount: number;
  blockedByEdgesCount: number;
  byWave: Array<{
    wave: number;
    deliveries: number;
    doneDeliveries: number;
    totalPoints: number;
    donePoints: number;
  }>;
  statusCounts: Record<string, number>;
}

export function isCountedDone(item: RoadmapItem): boolean {
  return (
    item.includedInDenominator &&
    item.state === 'closed' &&
    item.stateReason === 'completed' &&
    item.nativeStatus === 'Done'
  );
}

export function computeRoadmapSummary(config: RoadmapConfig): RoadmapSummary {
  const deliveries = config.items.filter((i) => i.includedInDenominator);
  const done = deliveries.filter(isCountedDone);
  const totalPoints = deliveries.reduce((s, i) => s + (i.weight ?? 0), 0);
  const donePoints = done.reduce((s, i) => s + (i.weight ?? 0), 0);
  const percent = totalPoints > 0 ? Math.round((donePoints / totalPoints) * 10000) / 100 : 0;

  const waveMap = new Map<number, RoadmapItem[]>();
  const statusCounts: Record<string, number> = {};
  let subIssuesCount = 0;
  let blockedByEdgesCount = 0;

  for (const item of config.items) {
    statusCounts[item.nativeStatus] = (statusCounts[item.nativeStatus] ?? 0) + 1;
    if (item.parent === 1) subIssuesCount++;
    blockedByEdgesCount += item.blockedBy.length;
    if (item.includedInDenominator) {
      const list = waveMap.get(item.wave) ?? [];
      list.push(item);
      waveMap.set(item.wave, list);
    }
  }

  const byWave = Array.from(waveMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([wave, list]) => ({
      wave,
      deliveries: list.length,
      doneDeliveries: list.filter(isCountedDone).length,
      totalPoints: list.reduce((s, i) => s + (i.weight ?? 0), 0),
      donePoints: list.filter(isCountedDone).reduce((s, i) => s + (i.weight ?? 0), 0),
    }));

  return {
    totalDeliveries: deliveries.length,
    doneDeliveries: done.length,
    totalPoints,
    donePoints,
    remainingPoints: totalPoints - donePoints,
    percent,
    subIssuesCount,
    blockedByEdgesCount,
    byWave,
    statusCounts,
  };
}

export function detectDependencyCycle(items: readonly RoadmapItem[]): number[] | null {
  const byNum = new Map(items.map((i) => [i.number, i]));
  const state = new Map<number, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done

  const dfs = (num: number, stack: number[]): number[] | null => {
    state.set(num, 1);
    stack.push(num);
    const item = byNum.get(num);
    for (const dep of item?.blockedBy ?? []) {
      const st = state.get(dep) ?? 0;
      if (st === 1) return [...stack.slice(stack.indexOf(dep)), dep];
      if (st === 0) {
        const cycle = dfs(dep, stack);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    state.set(num, 2);
    return null;
  };

  for (const item of items) {
    if ((state.get(item.number) ?? 0) === 0) {
      const cycle = dfs(item.number, []);
      if (cycle) return cycle;
    }
  }
  return null;
}

export function validateRoadmapConfig(raw: unknown): {
  config: RoadmapConfig;
  summary: RoadmapSummary;
  errors: string[];
} {
  const parsed = RoadmapConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Configuração de roadmap inválida: ${parsed.error.message}`);
  }
  const config = parsed.data;
  const errors: string[] = [];
  const nums = new Set<number>();

  for (const item of config.items) {
    if (nums.has(item.number)) errors.push(`Issue duplicada #${item.number}`);
    nums.add(item.number);
    if (item.includedInDenominator && item.weight === null) {
      errors.push(`Issue #${item.number} no denominador sem peso Fibonacci`);
    }
    if (!item.includedInDenominator && item.weight !== null) {
      errors.push(`Issue #${item.number} fora do denominador não deve ter peso`);
    }
    if (
      item.state === 'closed' &&
      item.nativeStatus === 'Done' &&
      item.stateReason !== 'completed'
    ) {
      errors.push(`Issue #${item.number} marcada Done sem stateReason="completed"`);
    }
  }

  for (const item of config.items) {
    if (item.parent !== null && !nums.has(item.parent)) {
      errors.push(`Issue #${item.number} referencia parent inexistente #${item.parent}`);
    }
    for (const dep of item.blockedBy) {
      if (!nums.has(dep)) {
        errors.push(`Issue #${item.number} referencia blockedBy inexistente #${dep}`);
      }
      if (dep === item.number) {
        errors.push(`Issue #${item.number} bloqueia a si mesma`);
      }
    }
  }

  const releaseVersions = new Set<string>();
  const releaseMilestones = new Set<number>();
  const releaseIssues = new Set<number>();
  for (const release of config.releases ?? []) {
    if (releaseVersions.has(release.version) || releaseMilestones.has(release.milestone))
      errors.push(`Versão ou milestone duplicada: ${release.version}`);
    releaseVersions.add(release.version);
    releaseMilestones.add(release.milestone);
    for (const number of release.issues) {
      if (!nums.has(number) || releaseIssues.has(number))
        errors.push(`Issue de release inexistente ou duplicada #${number}`);
      releaseIssues.add(number);
    }
  }

  const cycle = detectDependencyCycle(config.items);
  if (cycle)
    errors.push(`Ciclo de dependências detectado: ${cycle.map((n) => `#${n}`).join(' -> ')}`);

  const seenSnapKeys = new Set<string>();
  for (const snap of config.snapshots) {
    const key = snap.observedAt ?? snap.date;
    if (seenSnapKeys.has(key)) errors.push(`Snapshot duplicado em ${key}`);
    seenSnapKeys.add(key);
    if (snap.donePoints + snap.remainingPoints !== snap.totalPoints) {
      errors.push(`Snapshot ${snap.date}: donePoints + remainingPoints != totalPoints`);
    }
  }

  const summary = computeRoadmapSummary(config);
  const latest = config.snapshots[config.snapshots.length - 1]!;
  if (
    latest.totalPoints !== summary.totalPoints ||
    latest.donePoints !== summary.donePoints ||
    latest.doneCount !== summary.doneDeliveries
  ) {
    errors.push(
      `Último snapshot (${latest.date}) diverge do estado atual (${summary.donePoints}/${summary.totalPoints} SP, ${summary.doneDeliveries}/${summary.totalDeliveries})`,
    );
  }

  return { config, summary, errors };
}
