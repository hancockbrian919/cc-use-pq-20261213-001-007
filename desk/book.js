import { estimateGroup } from "../routing/campaign.js";
import { normalize, schedule, inspect } from "../routing/search.js";
import {
  requireRule,
  balance,
  symbol,
} from "../workshop/qualification.js";
import { createHash } from "node:crypto";
function seal(value) {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}
export class Book {
  #orders = new Map();
  #receipts = new Map();
  #revision = 0;
  #floor;
  #write;
  constructor(floor, history = [], write = () => {}) {
    this.#floor = floor;
    for (const event of history) {
      const receipt = this.apply(event.input);
      requireRule(
        receipt.revision === event.revision &&
          seal(receipt) === event.hash,
        "历史记录不一致",
      );
    }
    requireRule(this.#revision === history.length, "重复历史记录");
    this.#write = write;
  }
  list() {
    return {
      revision: this.#revision,
      orders: structuredClone([...this.#orders.values()]),
    };
  }
  availability() {
    return balance(this.#floor, this.#orders.values());
  }
  preview(raw) {
    const request = normalize(raw);
    const result = schedule(this.#floor, this.availability(), request);
    const current = this.#orders.get(request.id);
    const revision = this.#revision;
    if (current?.state === "active")
      return {
        request,
        revision,
        reason: "订单已确认",
        matrix: result.matrix,
      };
    const token = result.offer
      ? seal({ request, revision, offer: result.offer })
      : null;
    return { request, revision, ...result, token };
  }
  joint(inputs) {
    const result = estimateGroup(
      this.#floor,
      this.availability(),
      inputs,
    );
    for (const request of result.requests)
      requireRule(
        this.#orders.get(request.id)?.state !== "active",
        request.id + " 已有承诺",
      );
    return {
      ...result,
      revision: this.#revision,
      token: result.winner
        ? seal([this.#revision, result.winner])
        : null,
    };
  }
  apply(raw) {
    const input = structuredClone(raw);
    const { action, key } = input;
    symbol(key);
    const fingerprint = seal(input);
    if (this.#receipts.has(key)) {
      const old = this.#receipts.get(key);
      requireRule(
        old.fingerprint === fingerprint,
        "流水号已用于其他操作",
      );
      return structuredClone(old.receipt);
    }
    const revision = this.#revision + 1;
    if (action === "group") {
      const offer = this.joint(input.requests);
      requireRule(
        offer.winner && offer.token === input.token,
        "联排条件已变更",
      );
      const orders = offer.winner.orders.map((order) => ({
        ...order,
        revision,
        state: "active",
      }));
      const receipt = { key, revision, orders };
      this.#write?.({ input, revision, hash: seal(receipt) });
      for (const item of orders) this.#orders.set(item.id, item);
      this.#revision = revision;
      this.#receipts.set(key, { fingerprint, receipt });
      return structuredClone(receipt);
    }
    let order;
    if (action === "book") {
      const quote = this.preview(input.request);
      requireRule(
        quote.offer && quote.token === input.token,
        "报价失效，请重新试排",
      );
      const { request, offer } = quote;
      const total = inspect(
        this.#floor,
        this.availability(),
        request,
        offer.steps,
      );
      requireRule(total === offer.total, "报价金额不一致");
      order = {
        id: request.id,
        request,
        ...offer,
        state: "active",
        revision,
      };
    } else {
      requireRule(action === "release", "操作不支持");
      const old = this.#orders.get(symbol(input.id));
      requireRule(
        old?.state === "active" && old.revision === input.revision,
        "承诺已变更",
      );
      order = { ...old, state: "released", revision };
    }
    const receipt = { key, revision, order };
    this.#write?.({ input, revision, hash: seal(receipt) });
    this.#orders.set(order.id, order);
    this.#revision = revision;
    this.#receipts.set(key, { fingerprint, receipt });
    return structuredClone(receipt);
  }
}
