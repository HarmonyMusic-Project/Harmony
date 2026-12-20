// Keeps a count of everything the render creates that must be given back (GL buffers, textures, programs, listeners,
// frame requests, timers). `disposeAll` frees what is left, newest first, and never throws. A tracker can have children
// (the GL backend owns one that it empties on a lost context), and the counts include them.

export type ResourceKind = 'buffer' | 'texture' | 'program' | 'shader' | 'vao' | 'listener' | 'raf' | 'timer';

export type ResourceCounts = Readonly<Record<ResourceKind, number>>;

const KINDS: readonly ResourceKind[] = ['buffer', 'texture', 'program', 'shader', 'vao', 'listener', 'raf', 'timer'];

export class ResourceTracker {
	private nextId = 1;
	private readonly items = new Map<number, { kind: ResourceKind; free: () => void }>();
	private readonly children = new Set<ResourceTracker>();

	/** Registers something to free. Returns the id to hand to `release`. */
	add(kind: ResourceKind, free: () => void): number {
		const id = this.nextId++;
		this.items.set(id, { kind, free });
		return id;
	}

	/** Frees one thing now. A second call (or an unknown id) does nothing. */
	release(id: number): void {
		const item = this.items.get(id);
		if (!item) return;
		this.items.delete(id);
		try {
			item.free();
		} catch {
			// A free that fails (a lost context, for one) leaves nothing more to do.
		}
	}

	/** Adds an event listener and registers its removal. */
	listen(target: EventTarget, type: string, handler: EventListener, options?: AddEventListenerOptions): number {
		target.addEventListener(type, handler, options);
		return this.add('listener', () => target.removeEventListener(type, handler, options));
	}

	child(): ResourceTracker {
		const child = new ResourceTracker();
		this.children.add(child);
		return child;
	}

	/** Frees everything of this tracker and its children. The tracker can be used again afterwards. */
	disposeAll(): void {
		for (const child of this.children) child.disposeAll();
		const ids = [...this.items.keys()].reverse();
		for (const id of ids) this.release(id);
	}

	/** Frees this tracker's things, then forgets it from its parent's view (children stay owned by the parent). */
	discardChild(child: ResourceTracker): void {
		child.disposeAll();
		this.children.delete(child);
	}

	counts(): ResourceCounts {
		const total = Object.fromEntries(KINDS.map((kind) => [kind, 0])) as Record<ResourceKind, number>;
		for (const item of this.items.values()) total[item.kind]++;
		for (const child of this.children) {
			const sub = child.counts();
			for (const kind of KINDS) total[kind] += sub[kind];
		}
		return total;
	}

	get size(): number {
		const c = this.counts();
		return KINDS.reduce((sum, kind) => sum + c[kind], 0);
	}
}
