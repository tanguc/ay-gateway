import { provider } from "./words";

export function finds(query: string, ...fields: (string | null | undefined)[]) {
  const text = fields.filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every((word) => text.includes(word));
}

export function providersOf(ids: string[]) {
  return [...new Set(ids.filter(Boolean).map(provider))].sort((a, b) => a.localeCompare(b));
}

export function accountLabel(name: string, kind?: string, plan?: string | null) {
  return [name, kind, plan].filter(Boolean).join(", ");
}

export function distinctLabels(labels: Map<string, string>) {
  const ids = new Map<string, string[]>();
  for (const [id, label] of labels) {
    const key = label.toLowerCase();
    const same = ids.get(key) ?? [];
    same.push(id);
    ids.set(key, same);
  }
  const result = new Map(labels);
  for (const same of ids.values()) {
    if (same.length < 2) continue;
    same.sort().forEach((id, i) => result.set(id, `${labels.get(id)} (${i + 1})`));
  }
  return result;
}
