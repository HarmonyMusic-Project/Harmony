/** Puts something in a map kept as a cache, and lets go of the oldest beyond `most`. */
export function keepLatest<K, V>(map: Map<K, V>, key: K, value: V, most: number) {
	map.delete(key);
	map.set(key, value);
	while (map.size > most) map.delete(map.keys().next().value as K);
}
