'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
	readonly children: ReactNode;
	readonly fallback: ReactNode;
}

/** Keeps a failure of the BETA (or of loading it) inside its own box: the player and the classic looks stay as they are. */
export class VisualizerErrorBoundary extends Component<Props, { failed: boolean }> {
	override state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	override componentDidCatch(error: Error, info: ErrorInfo) {
		console.error('Visualizer BETA failed', error, info.componentStack);
	}

	override render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}
