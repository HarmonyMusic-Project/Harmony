// Reads a song's beats, key and loudness off the page's main thread: it takes a second or two, and playing music mustn't stutter.
import { analyse } from './automixDsp';

const scope = self as unknown as {
	onmessage:
		| ((
				event: MessageEvent<{
					id: number;
					channels: Float32Array[];
					sampleRate: number;
				}>
		  ) => void)
		| null;
	postMessage: (message: unknown) => void;
};

scope.onmessage = ({ data }) => {
	try {
		scope.postMessage({
			id: data.id,
			analysis: analyse(data.channels, data.sampleRate)
		});
	} catch {
		scope.postMessage({ id: data.id, analysis: null });
	}
};
