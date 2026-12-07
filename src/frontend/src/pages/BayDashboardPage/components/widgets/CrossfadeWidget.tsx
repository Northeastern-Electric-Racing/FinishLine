/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Box } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { PublicBayDashboardWidget } from 'shared';
import { BayDashboardWidgetProps } from '../../../../utils/bay-dashboard.utils';
import BayDashboardWidgetView from './BayDashboardWidgetView';

// duration of crossfade animation
const CROSSFADE_MS = 1000;

// only animate when widget changes, checked by type + order + text combination
const widgetContentKey = (widget: PublicBayDashboardWidget) => `${widget.type}:${widget.order}:${widget.text ?? ''}`;

interface FadeLayerProps {
  fadeIn: boolean; // true for new widget rotating in, false for old widgets
  onFinishedFadingOut?: () => void; // fading-out layer has become fully invisible, parent stops rendering it
  children: React.ReactNode;
}

/**
 * A single widget's layer in the crossfade stack.
 * Layers are rendered on top of each other so incoming/outcoming widgets can overlap while
 * their opacities transition to produce the crossfade effect.
 */
const FadeLayer: React.FC<FadeLayerProps> = ({ fadeIn, onFinishedFadingOut, children }) => {
  const [opacity, setOpacity] = useState(fadeIn ? 0 : 1);

  useEffect(() => {
    if (fadeIn) {
      // mount at opacity 0 and flip to 1 to signal the browser to trigger the animation
      const frame = requestAnimationFrame(() => setOpacity(1));
      return () => cancelAnimationFrame(frame);
    }

    // tells parent to remove it once fade-out animation is complete
    setOpacity(0);
    const removeAfterFadeOut = setTimeout(() => onFinishedFadingOut?.(), CROSSFADE_MS);
    return () => clearTimeout(removeAfterFadeOut);
  }, [fadeIn, onFinishedFadingOut]);

  return <Box sx={{ position: 'absolute', inset: 0, opacity, transition: `opacity ${CROSSFADE_MS}ms` }}>{children}</Box>;
};

interface CrossfadeWidgetProps extends BayDashboardWidgetProps {
  fallbackWidget?: PublicBayDashboardWidget;
}

// a single widget in the crossfade stack
interface WidgetLayer {
  widget: PublicBayDashboardWidget;
  id: number; // identifier for layer to ensure uniqueness on re-render
  contentKey: string; // layers cached widgetContentKey
}

/**
 * Renders a slot's current widget and handles crossfade opacity between outgoing and incoming widget on rotation.
 */
const CrossfadeWidget: React.FC<CrossfadeWidgetProps> = ({ widget, size, slug, fallbackWidget }) => {
  // holds current widget in the widget stack, pushes new widget to crossfade stack to fade it in
  // old widget is removed from crossfade stack once fade-out animation finishes
  const [layers, setLayers] = useState<WidgetLayer[]>(() => [{ widget, id: 0, contentKey: widgetContentKey(widget) }]);
  const nextLayerId = useRef(1);

  // caches one onFinishedFadingOut callback per layer id instead of creating a new one on each render
  const removeLayerCallbacks = useRef(new Map<number, () => void>());
  const getRemoveLayerCallback = (id: number) => {
    let callback = removeLayerCallbacks.current.get(id);
    if (!callback) {
      callback = () => {
        setLayers((previousLayers) => previousLayers.filter((l) => l.id !== id));
        removeLayerCallbacks.current.delete(id); // drop layer's cached callback after it's used
      };
      removeLayerCallbacks.current.set(id, callback);
    }
    return callback;
  };

  useEffect(() => {
    setLayers((previousLayers) => {
      const currentTopLayer = previousLayers[previousLayers.length - 1];
      const incomingContentKey = widgetContentKey(widget);

      // nothign to animate if the widget prop changed but the content did not
      if (currentTopLayer.contentKey === incomingContentKey) return previousLayers;

      // new content is added to the top of the stack and triggers the crossfade over the current layer
      return [...previousLayers, { widget, id: nextLayerId.current++, contentKey: incomingContentKey }];
    });
  }, [widget]);

  return (
    <Box sx={{ position: 'relative', width: '100%', height: '100%' }}>
      {layers.map((layer, index) => {
        const isNewestLayer = index === layers.length - 1;

        return (
          <FadeLayer key={layer.id} fadeIn={isNewestLayer} onFinishedFadingOut={getRemoveLayerCallback(layer.id)}>
            <BayDashboardWidgetView widget={layer.widget} size={size} slug={slug} fallbackWidget={fallbackWidget} />
          </FadeLayer>
        );
      })}
    </Box>
  );
};

export default CrossfadeWidget;
