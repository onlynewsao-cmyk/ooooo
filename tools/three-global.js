// Entry point for a classic-script global bundle. The game files remain classic scripts;
// this wrapper exposes Three.js r187 as window.THREE without downloading an external CDN.
import * as THREE from 'three';

// Preserve the r149 colour-input behaviour before game materials are constructed.
THREE.ColorManagement.enabled = false;

export * from 'three';
