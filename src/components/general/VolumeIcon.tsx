import type { IconBaseProps } from 'react-icons';
import { MdVolumeDown, MdVolumeMute, MdVolumeOff, MdVolumeUp } from 'react-icons/md';

/** The speaker that matches the volume: crossed out when muted or at nothing, then one sound wave, two, three. */
export const volumeIconFor = (volume: number, muted: boolean) =>
	muted || volume <= 0 ? MdVolumeOff : volume < 0.15 ? MdVolumeMute : volume < 0.6 ? MdVolumeDown : MdVolumeUp;

export default function VolumeIcon({ volume, muted, ...props }: Readonly<{ volume: number; muted: boolean } & IconBaseProps>) {
	const Icon = volumeIconFor(volume, muted);
	return <Icon {...props} />;
}
