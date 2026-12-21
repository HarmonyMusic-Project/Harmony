import { type ReactNode, memo } from 'react';

/** Stops drawing its children again while `frozen`: a closing menu keeps the items it had, whatever choosing one changed. */
export default memo(
	function Freeze({ children }: Readonly<{ frozen: boolean; children: ReactNode }>) {
		return <>{children}</>;
	},
	(_, next) => next.frozen
);
