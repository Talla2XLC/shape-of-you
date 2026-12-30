<script setup lang="ts">
const paths = {
  globe: "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12ZM2 12H22M12 2C6 7 6 17 12 22C18 17 18 7 12 2Z",
  check: "M5 12L10 17L20 6",
  shield: "M12 2L21 6V12Q21 18 12 22Q3 18 3 12V6ZM8 12L11 15 16 9",
  lock: "M7 10V7A5 5 0 1 1 17 7V10M5 10H19V21H5ZM12 14V17",
  today: "M3 4H10V11H3Z M14 4H21V8H14Z M3 15H10V21H3Z M14 12H21V21H14Z",
  journal: "M3 6H21V21H3Z M7 3V8M17 3V8M3 11H21M8 16H11",
  connections: "M9 15L15 9M6 12L4 14A4 4 0 0 0 10 20L13 17M11 7L14 4A4 4 0 0 1 20 10L18 12",
  settings: "M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7ZM4 21V19A8 5 0 0 1 20 19V21Z",
  coach: "M10 3Q10 11 19 13Q10 14 10 22Q9 14 1 13Q9 11 10 3ZM19 2V8M16 5H22",
  weight_kg: "M5 3H19Q22 3 22 6L20 19Q20 21 17 21H7Q4 21 4 19L2 6Q2 3 5 3ZM7 9Q12 4 17 9M12 12L15 8",
  calories_kcal: "M13 2C14 9 5 8 5 15A7 7 0 0 0 19 15Q19 11 16 8L14 12Q16 6 13 2ZM12 14Q7 20 12 21Q17 20 12 14",
  workout_session_count: "M3 8V16M6 5V19M18 5V19M21 8V16M6 12H18",
  readiness_score: "M2 12H7L10 4 14 20 17 12H22",
  protein_g: "M4 3V9Q7 13 10 9V3M7 3V21M19 3Q13 7 15 13H19M19 3V21",
  next: "M9 5L16 12 9 19",
  system: "M3 4H21V17H3ZM12 17V21M8 21H16",
  light: "M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12ZM12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5",
  dark: "M21 14A9 9 0 0 1 10 3A9.2 9.2 0 1 0 21 14Z"
};
defineProps<{ name: keyof typeof paths }>();
</script>
<template>
  <svg
    aria-hidden="true"
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    stroke-width="1.75"
  >
    <path :d="paths[name]" />
  </svg>
</template>
