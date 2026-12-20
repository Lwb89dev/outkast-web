export class BoundedMap extends Map {
  constructor(limit) {
    super();
    this.limit = limit;
  }
  set(key, value) {
    super.set(key, value);
    if (this.size > this.limit) this.delete(this.keys().next().value);
    return this;
  }
}
export class BoundedSet extends Set {
  constructor(limit) {
    super();
    this.limit = limit;
  }
  add(value) {
    super.add(value);
    if (this.size > this.limit) this.delete(this.values().next().value);
    return this;
  }
}
// Keeps the newest events by `created_at`, whatever order they arrive in. A first-in-first-out cap is wrong for
// relay history: relays send their newest events first, so it would evict exactly those and keep the oldest.
export class NewestEventMap extends Map {
  constructor(limit, slack = Math.ceil(limit / 10)) {
    super();
    this.limit = limit;
    this.slack = slack;
  }
  set(key, event) {
    super.set(key, event);
    if (this.size > this.limit + this.slack) {
      // Pruned in batches, so a long history costs one sort per `slack` arrivals rather than one per event.
      const oldest = [...this.entries()].sort(([, a], [, b]) => a.created_at - b.created_at);
      for (const [id] of oldest.slice(0, this.size - this.limit)) this.delete(id);
    }
    return this;
  }
}
