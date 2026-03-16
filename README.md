![ThermaFlow Header](header.png)

# 🌡️ ThermaFlow | Underfloor Heating Design & Simulation

ThermaFlow is a high-fidelity, interactive simulator for underfloor heating systems. It combines powerful drawing tools with a robust **FDM 3.0 (Finite Difference Method)** physics engine to provide accurate thermal modeling in real-time.

## 🚀 Key Features

*   **Interactive Design Tools**: Draw rooms, walls, windows, and doors with ease.
*   **Automatic Loop Generation**: Generate optimized heating pipe layouts (inward/outward spiral) based on room geometry.
*   **FDM 3.0 Physics Engine**: High-precision multi-layer simulation of heat conduction, convection, and perimeter losses.
*   **Vertical Thermal Profiling**: Independent modeling of slab, floor surface, and stratified air layers for maximum realism.
*   **Surface Radiation Exchange**: Real-time calculation of radiative heat transfer between the floor and the environment.
*   **Real-time Heatmap**: Visual feedback on floor and air temperature distribution with adjustable transparency.
*   **Dynamic Controls**: Tweak water temperature, outside temperature, pipe spacing, and insulation levels on the fly.
*   **Technical Metrics**: Monitor efficiency, total pipeline length, and average air temperature with live charting.

## 🛠️ Tech Stack

*   **Logic**: Vanilla JavaScript (ES6+)
*   **Rendering**: HTML5 Canvas (Dynamic DPR handling)
*   **Styling**: Modern CSS3 (Glassmorphism, Flex/Grid)
*   **Typography**: Google Fonts (Outfit & Segoe UI)

## 🏎️ Quick Start

1.  **Clone the repository**:
    ```bash
    git clone https://github.com/[your-username]/thermaflow.git
    cd thermaflow
    ```

2.  **Run the local server**:
    Simply run the `serve.bat` file on Windows. This script automatically detects if you have Python or Node.js installed and starts a local development server on `http://localhost:8080`.

3.  **Open in Browser**:
    Navigate to `http://localhost:8080` in your preferred modern browser.

## 🧠 Physics & Simulation

ThermaFlow uses a **Finite Difference Method** to solve thermal diffusion across a discrete grid.

### Key Constants:
*   **Concrete Conductivity**: 1.8 W/m·K
*   **Node Heat Capacity**: 2400 J/K (per 10cm concrete node)
*   **Water Segment Capacity**: 83.6 J/K
*   **Time Step**: 1-minute steps accelerated for visualization.

### Calculation Logic:
1.  **Structural Diffusion**: Thermal energy propagates through the floor mass via Laplacian-based conduction.
2.  **Boundary Interaction**: Heat loss is calculated dynamically based on wall/window insulation and exterior temperatures.
3.  **Convective Coupling**: Air temperature is calculated using convective heat transfer coefficients ($h_c$) between the floor surface and the internal volume.

## 🎨 Controls Guide

*   🏠 **Room**: Create rectangular enclosures instantly.
*   🧱 **Wall**: Draw custom structural layouts.
*   🪟 **Window**: Place windows to simulate higher thermal loss areas.
*   🧹 **Erase**: Remove specific elements from your design.
*   🌀 **Generate Loops**: automatically populate rooms with high-efficiency heating circuits.
*   ▶️ **Run Simulation**: Start the thermal engine and watch the heat spread.

---

*Stay efficient, keep warm.* 🔥
