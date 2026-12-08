<script setup>
import { onMounted, onBeforeUnmount, watch, ref } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, HeatmapChart, ScatterChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent, VisualMapComponent, MarkAreaComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
echarts.use([BarChart, LineChart, HeatmapChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, VisualMapComponent, MarkAreaComponent, CanvasRenderer])
const props = defineProps({ option: Object, height: { default: '220px' } })
const emit = defineEmits(['select'])
const el = ref(); let chart, observer
onMounted(() => { chart = echarts.init(el.value); chart.setOption(props.option); chart.on('click', p => emit('select', p)); observer = new ResizeObserver(() => chart?.resize()); observer.observe(el.value) })
watch(() => props.option, value => chart?.setOption(value, { notMerge: true }), { deep: true })
onBeforeUnmount(() => { observer?.disconnect(); chart?.dispose() })
</script>
<template><div ref="el" class="chart" :style="{ height }" role="img" aria-label="交互式统计图表"></div></template>
