// One clock, about 30 times a second, for what moves all the time in the background of the app (the backdrop, the bars on the
// playing song). Asking for every frame and skipping most of them has the browser put together a whole frame each time, up
// to 165 times a second on a fast screen, which cost more than what was being drawn. And sharing one means that what
// they draw lands in the same frames.

type Step = (now: number) => void;

/** How long after a frame the next is asked for (ms): the first one after that is a 60 Hz screen's second, with room to spare. */
const WAIT = 26;

const steps = new Set<Step>();
let timer: ReturnType<typeof setTimeout> | undefined;
let frame = 0;

const run = (now: number) => {
	timer = setTimeout(ask, WAIT);
	for (const step of steps) step(now);
};
// Frames stop while the page is hidden, and with them all of this.
const ask = () => {
	frame = requestAnimationFrame(run);
};

/** Calls `step` about 30 times a second, while the page is showing, until the returned function is called. */
export function paced(step: Step) {
	steps.add(step);
	if (steps.size === 1) ask();
	return () => {
		steps.delete(step);
		if (steps.size > 0) return;
		clearTimeout(timer);
		cancelAnimationFrame(frame);
	};
}
