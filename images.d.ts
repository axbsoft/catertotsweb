// Type declarations for static image imports (handled by Vite at build time).
declare module '*.svg' { const src: string; export default src; }
declare module '*.webp' { const src: string; export default src; }
declare module '*.png' { const src: string; export default src; }
declare module '*.jpg' { const src: string; export default src; }
declare module '*.jpeg' { const src: string; export default src; }
