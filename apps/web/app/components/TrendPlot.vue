<script setup lang="ts">
import type { ProgressOverview } from "~/lib/progress";
const props = defineProps<{ series: ProgressOverview["metrics"][number]; from: string; to: string; label: string }>();
const { date, number } = useLanguage();
const plot = ref<SVGSVGElement>();
const width = ref(520);
const observer = new ResizeObserver(([entry]) => {
  if (entry) width.value = Math.max(200, entry.contentRect.width);
});
onMounted(() => { if (plot.value) observer.observe(plot.value); });
onUnmounted(() => observer.disconnect());

const graph = computed(() => {
  const start = Date.parse(props.from);
  const duration = Date.parse(props.to) - start;
  const values = props.series.points.map(point => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low;
  const ticks = span ? [high, (low + high) / 2, low] : [low];
  const inset = Math.max(40, ...ticks.map(tick => number(tick).length * 7 + 7));
  const x = (fraction: number) => inset + fraction * (width.value - inset - 27);
  const y = (value: number) => span ? 16 + 138 * (high - value) / span : 85;
  const points = props.series.points.map(point => ({
    ...point, x: x((Date.parse(point.localDate) - start) / Math.max(1, duration)), y: y(point.value)
  }));
  const steps = width.value < 400 ? 2 : 4;
  const labels = Array.from({ length: steps + 1 }, (_, index) => {
    const day = new Date(start + Math.round(index / steps * duration / 86400000) * 86400000);
    return { x: x(index / steps), label: date(day.toISOString().slice(0, 10), { day: "numeric", month: "short" }) };
  });
  return { points, labels, inset, ticks: ticks.map(value => ({ value, y: y(value) })) };
});
</script>
<template>
  <svg
    ref="plot"
    role="img"
    class="progress-chart"
    :aria-label="label"
    width="100%"
    height="196"
  >
    <g
      v-for="tick in graph.ticks"
      :key="tick.value"
    >
      <text
        x="0"
        :y="tick.y + 4"
      >{{ number(tick.value) }}</text>
      <line
        class="grid-line"
        :x1="graph.inset"
        x2="98%"
        :y1="tick.y"
        :y2="tick.y"
      />
    </g>
    <text
      v-for="item in graph.labels"
      :key="item.x"
      :x="item.x"
      y="185"
      text-anchor="middle"
    >{{ item.label }}</text>
    <polyline
      class="chart-line"
      :points="graph.points.map(p => p.x + ',' + p.y).join(' ')"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linejoin="round"
    />
    <g
      v-for="point in graph.points"
      :key="point.localDate"
    >
      <line
        class="chart-guide"
        :x1="point.x"
        :x2="point.x"
        :y1="point.y"
        y2="155"
      />
      <circle
        class="chart-point"
        :cx="point.x"
        :cy="point.y"
        :r="graph.points.length > 90 ? 1.5 : 3.8"
      >
        <title>{{ date(point.localDate) }} · {{ number(point.value) }} {{ label }}</title>
      </circle>
    </g>
  </svg>
</template>
<style scoped>
.progress-chart { display:block; margin-top:10px; }
text { font: 11px system-ui; fill:var(--muted); }
.grid-line { stroke:var(--line); stroke-dasharray:3 4; }
.chart-point { fill:currentColor; stroke:var(--panel); }
.chart-guide { stroke:currentColor; opacity:.09; }
</style>
