import { CustomChart, LineChart } from 'echarts/charts';
import {
  AxisPointerComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';

echarts.use([
  CustomChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  MarkAreaComponent,
  AxisPointerComponent,
  CanvasRenderer,
]);

export type EChartsOption = echarts.EChartsCoreOption;

/**
 * Thin React wrapper around an ECharts instance: init once, replace the option on change, resize
 * with the container, report clicks as x-axis values (ms) so the parent can select a time.
 */
export function EChart({
  option,
  height,
  onSelectX,
  ariaLabel,
}: {
  option: EChartsOption;
  height: number;
  onSelectX?: (xMs: number) => void;
  ariaLabel: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const onSelectRef = useRef(onSelectX);

  useEffect(() => {
    onSelectRef.current = onSelectX;
  }, [onSelectX]);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: 'canvas' });
    chart.current = c;
    const zr = c.getZr();
    const onClick = (e: { offsetX: number; offsetY: number }) => {
      if (!onSelectRef.current) return;
      // Charts can have two panels on the same time axis.
      const gridIndex = [0, 1].find((i) => c.containPixel({ gridIndex: i }, [e.offsetX, e.offsetY]));
      if (gridIndex === undefined) return;
      const v = c.convertFromPixel({ gridIndex }, [e.offsetX, e.offsetY]) as number[] | number;
      const x = Array.isArray(v) ? v[0] : v;
      if (typeof x === 'number' && Number.isFinite(x)) onSelectRef.current(x);
    };
    zr.on('click', onClick);
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    // Canvas text does not update by itself when the web font arrives after the first drawing.
    let alive = true;
    void document.fonts?.ready.then(() => alive && c.getZr().refresh());
    return () => {
      alive = false;
      ro.disconnect();
      zr.off('click', onClick);
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option, { notMerge: true, lazyUpdate: true });
  }, [option]);

  return <div ref={el} role="img" aria-label={ariaLabel} style={{ height, width: '100%' }} />;
}
