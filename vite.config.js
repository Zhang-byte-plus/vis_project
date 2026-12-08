import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({ plugins: [vue()], build: { chunkSizeWarningLimit: 1100, rollupOptions: { output: { manualChunks: { charts: ['echarts'], map: ['leaflet'], scene: ['@deck.gl/core','@deck.gl/layers','@deck.gl/geo-layers'] } } } } })
