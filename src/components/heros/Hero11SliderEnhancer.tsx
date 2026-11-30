import { useEffect } from 'react';
import BleedSlider from 'bleed-slider';

const sliderMediaQuery = '(min-width: 712px) and (max-width: 1018px)';

export default function Hero11SliderEnhancer(): null {
  useEffect(() => {
    const sliderBreakpoint = window.matchMedia(sliderMediaQuery);
    let guardedTrack: HTMLElement | null = null;
    let handlePointerDown: ((event: PointerEvent) => void) | null = null;
    let clearPointerDown: (() => void) | null = null;

    const removeSelectionGuard = () => {
      if (!guardedTrack || !handlePointerDown || !clearPointerDown) return;

      guardedTrack.removeEventListener('pointerdown', handlePointerDown);
      guardedTrack.removeEventListener('pointerup', clearPointerDown);
      guardedTrack.removeEventListener('pointercancel', clearPointerDown);
      guardedTrack.removeEventListener('lostpointercapture', clearPointerDown);
      guardedTrack.classList.remove('is-pointer-down');
      delete guardedTrack.dataset.hero11SelectionGuard;
      guardedTrack = null;
      handlePointerDown = null;
      clearPointerDown = null;
    };

    const initSlider = () => {
      const track = document.querySelector<HTMLElement>('.hero11-slider__track');
      if (!sliderBreakpoint.matches || !track) {
        removeSelectionGuard();
        return;
      }

      BleedSlider.enhance(track);
      if (guardedTrack === track || track.dataset.hero11SelectionGuard) return;

      removeSelectionGuard();
      handlePointerDown = (event) => {
        if (event.button === 0) track.classList.add('is-pointer-down');
      };
      clearPointerDown = () => track.classList.remove('is-pointer-down');
      guardedTrack = track;
      track.dataset.hero11SelectionGuard = 'true';
      track.addEventListener('pointerdown', handlePointerDown);
      track.addEventListener('pointerup', clearPointerDown);
      track.addEventListener('pointercancel', clearPointerDown);
      track.addEventListener('lostpointercapture', clearPointerDown);
    };

    initSlider();
    window.addEventListener('resize', initSlider);
    document.addEventListener('astro:page-load', initSlider);

    return () => {
      window.removeEventListener('resize', initSlider);
      document.removeEventListener('astro:page-load', initSlider);
      removeSelectionGuard();
    };
  }, []);

  return null;
}
