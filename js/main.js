import { HeatSimulator } from './simulator.js';

// Initialize the application once the DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Export globally for easier debugging in console if needed
    window.app = new HeatSimulator();
});
