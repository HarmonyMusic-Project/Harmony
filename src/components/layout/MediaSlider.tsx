import { Box, Center, Flex, Slider, SliderFilledTrack, SliderThumb, SliderTrack, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAtom } from 'jotai';
import { memo, useEffect, useRef, useState } from 'react';
import { BarLoader } from 'react-spinners';
import { currentMediaAtom } from '../../atoms/CurrentMediaAtom';
import { currentSecondsAtom } from '../../atoms/CurrentSecondsAtom';
import { discordActivityStatusAtom } from '../../atoms/DiscordActivityStatus';
import { mediaControlsAtom } from '../../atoms/MediaControlAtom';
import { mixFromSecondsAtom, mixSettledAtom, mixTransitionAtom } from '../../atoms/MixTransitionAtom';
import formatDuration from '../../util/formatDuration';
import { canControlAtom } from '../general/AppFlow';

export default memo(function MediaSlider({ seekTo, isDisabled }: { seekTo: any; isDisabled?: boolean }) {
	const [currentMedia] = useAtom(currentMediaAtom);
	const [mediaControls] = useAtom(mediaControlsAtom);
	const [currentSeconds] = useAtom(currentSecondsAtom);
	const [discordActivityStatus] = useAtom(discordActivityStatusAtom);
	// The host, or a guest given control: their seek moves the host's player.
	const [canControl] = useAtom(canControlAtom);
	const [mix] = useAtom(mixTransitionAtom);
	const [mixFromSeconds] = useAtom(mixFromSecondsAtom);
	const [settled] = useAtom(mixSettledAtom);
	const isDragging = useRef(false);
	// The last value the slider said it was moved to, kept here because the value it reports when let go of can be the one from
	// before: a quick click is over before the page has drawn the new value, and the seek would go back to where it was.
	const chosen = useRef<number | null>(null);
	const [sliderValue, setSliderValue] = useState(0);
	const [useSliderValue, setUseSliderValue] = useState(false);
	const seekTimeout = useRef<NodeJS.Timeout | null>(null);

	useEffect(() => {
		return () => {
			if (seekTimeout.current) clearTimeout(seekTimeout.current);
		};
	}, []);

	// While one song is mixed into the next the slider stays with the one going, until the player bar has finished showing
	// the mix (as the cover and the name do), though the audio may go on a while.
	const mixing = !!mix && mix.to.id === currentMedia?.id && !settled;
	const shown = mixing ? mix.from : currentMedia;
	const shownSeconds = mixing ? mixFromSeconds : currentSeconds;

	return (
		currentMedia &&
		shown && (
			<Center mt={discordActivityStatus.isOverlay ? '0px' : '5px'} mb='5px' h='16px'>
				<Box w='100%'>
					<AnimatePresence mode='wait'>
						<Flex w='100%' gap='12px'>
							<Text>{formatDuration(shownSeconds) ?? '00:00'}</Text>
							{!mediaControls?.isLoading ? (
								<Slider
									key='slider'
									as={motion.div}
									isReadOnly={!canControl || mediaControls?.isLoading || mixing}
									isDisabled={isDisabled}
									value={
										isDragging.current || useSliderValue
											? sliderValue
											: shown.duration > 0
												? (shownSeconds / shown.duration) * 100
												: 0
									}
									aria-label='track'
									colorScheme='gray'
									onChange={(v) => {
										if (!canControl) return;
										chosen.current = v;
										setSliderValue(v);
									}}
									onChangeStart={() => {
										isDragging.current = true;
									}}
									onChangeEnd={(released) => {
										const v = chosen.current ?? released;
										chosen.current = null;
										setSliderValue(v);
										const currentSecondsValue = (v / 100) * currentMedia.duration;
										seekTo(currentSecondsValue);

										isDragging.current = false;
										setUseSliderValue(true);
										if (seekTimeout.current) clearTimeout(seekTimeout.current);
										seekTimeout.current = setTimeout(() => {
											setUseSliderValue(false);
										}, 1000);
									}}
									focusThumbOnChange={false}
									initial={{ opacity: 0 }}
									animate={{ opacity: 1, transition: { duration: 0.2 } }}
									exit={{ opacity: 0, transition: { duration: 0.1 } }}
								>
									<SliderTrack>
										<SliderFilledTrack />
									</SliderTrack>
									<SliderThumb />
								</Slider>
							) : (
								<motion.div
									key='loader'
									initial={{ opacity: 0 }}
									animate={{
										opacity: 1,
										transition: { duration: 0.2 }
									}}
									exit={{
										opacity: 0,
										transition: { duration: 0.1 }
									}}
									style={{
										width: '100%',
										display: 'flex',
										alignItems: 'center'
									}}
								>
									<BarLoader
										color='#FFFFFF'
										width='100%'
										loading={true}
										cssOverride={{ borderRadius: '10px', display: 'block' }}
										aria-label='Loading'
									/>
								</motion.div>
							)}
							<Text>{formatDuration(shown.duration) ?? '--:--'}</Text>
						</Flex>
					</AnimatePresence>
				</Box>
			</Center>
		)
	);
});
