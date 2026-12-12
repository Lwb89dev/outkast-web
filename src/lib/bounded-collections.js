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
