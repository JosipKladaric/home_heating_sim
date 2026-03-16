export class PhysicsEngine {
    constructor(simulator) {
        this.sim = simulator;
    }

    calculateDesignScore(grid, power, count) {
        if (!grid || count === 0) return 0;
        let sum = 0, sumSq = 0;
        const h = this.sim.simH, w = this.sim.simW;
        const volGrid = this.sim.volumetricAirGrid;
        // Sample the "comfort zone" (layers 0-5, roughly 0m-1.5m)
        for (let z = 0; z < Math.min(6, this.sim.zLayers); z++) {
            for (let i = 0; i < w * h; i++) {
                if (this.sim.roomMask[i]) {
                    const idx = (z * w * h) + i;
                    sum += volGrid[idx];
                    sumSq += volGrid[idx] * volGrid[idx];
                    count++;
                }
            }
        }
        const mean = sum / count;
        const variance = (sumSq / count) - (mean * mean);
        const stdev = Math.sqrt(variance);

        const comfort = Math.max(0, 60 - (stdev * 15));
        const efficiency = Math.max(0, 40 - (power * 50 / (count * 0.01))); 
        
        return Math.min(100, Math.round(comfort + efficiency));
    }

    updateSim() {
        if (!this.sim.isSimulating || !this.sim.slabGrid) return;
        const { simW: w, simH: h, zLayers: zL, simScale, outsideTemp, radiatorTemp } = this.sim;
        
        // 1. Slab & Surface Physics (Thermal mass)
        this.updateSlabAndSurface(w, h, simScale, outsideTemp, radiatorTemp, this.sim.insulationFloor, this.sim.elements, this.sim.roomMask, this.sim.wallMask);

        // 2. 3D Volumetric CFD (Air movement)
        this.update3DPhysics(w, h, zL, simScale, outsideTemp, radiatorTemp, this.sim.elements, this.sim.roomMask);

        // 3. Analytics & Control
        let totalS = 0, count = 0;
        const volGrid = this.sim.volumetricAirGrid;
        const area = w * h;
        // Sample at 1.2m for representative average
        const layerIdx = 4 * area;
        for (let i = 0; i < area; i++) {
            if (this.sim.roomMask[i]) {
                totalS += volGrid[layerIdx + i];
                count++;
            }
        }

        const rawAvg = count > 0 ? totalS / count : outsideTemp;
        this.sim.smoothedAvg = (this.sim.smoothedAvg === undefined) ? rawAvg : this.sim.smoothedAvg * 0.95 + rawAvg * 0.05;

        // Static power estimation for boiler
        // (Roughly ΔT * Area * U-value)
        const dT = (this.sim.waterTemp - rawAvg);
        this.sim.totalPowerKW = Math.max(0, (dT * count * 0.005) / 1000); 
        this.sim.cumulativeEnergy += (this.sim.totalPowerKW * (1/60)); // Sim assumes physical time passage

        this.updateBoilerModulation();
        const score = this.calculateDesignScore(volGrid, this.sim.totalPowerKW, count);
        
        const scoreEl = document.getElementById('stat-score');
        if (scoreEl) scoreEl.textContent = `${score}%`;
    }

    updateSlabAndSurface(w, h, simScale, outsideTemp, radiatorTemp, insulationFloor, elements, roomMask, wallMask) {
        const subDT = 30 * 40;
        const nextSlab = new Float32Array(this.sim.slabGrid);
        const nextSurf = new Float32Array(this.sim.surfaceGrid);
        const slabProps = { concrete: { k: 1.8, C: 3200 }, anhydrite: { k: 2.5, C: 2400 }, timber: { k: 0.15, C: 800 } }[this.sim.selectedSlabType || 'concrete'];
        const k_slab = slabProps.k;
        const C_slab_node = slabProps.C;

        const rads = elements.filter(e => e.type === 'radiator');

        for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++) {
                const idx = j * w + i;
                const wx = (i * simScale) + this.sim.simOffsetX;
                const wy = (j * simScale) + this.sim.simOffsetY;
                
                if (roomMask[idx] === 0) {
                    let nearRad = false;
                    for (let k = 0; k < rads.length; k++) {
                        if (this.sim.distToSegment({ x: wx, y: wy }, { x: rads[k].x1, y: rads[k].y1 }, { x: rads[k].x2, y: rads[k].y2 }) < 15) { nearRad = true; break; }
                    }
                    if (!nearRad) { nextSlab[idx] = outsideTemp; nextSurf[idx] = outsideTemp; continue; }
                }

                let laplacian = 0;
                if (i > 0 && i < w - 1 && j > 0 && j < h - 1) {
                    laplacian = (this.sim.slabGrid[idx - 1] + this.sim.slabGrid[idx + 1] + this.sim.slabGrid[idx - w] + this.sim.slabGrid[idx + w] - 4 * this.sim.slabGrid[idx]);
                }
                const Q_diff = (k_slab * 0.01 * laplacian);
                const Q_to_surf = (1 / (this.sim.finishResistance + 0.04)) * 0.01 * (this.sim.slabGrid[idx] - this.sim.surfaceGrid[idx]);
                const Q_loss_ground = (1 / ((insulationFloor / 0.035) + 0.5)) * 0.01 * (this.sim.slabGrid[idx] - outsideTemp);

                nextSlab[idx] = this.sim.slabGrid[idx] + (subDT * (Q_diff - Q_to_surf - Q_loss_ground)) / C_slab_node;

                // 2. Heat Injection from Water Loops (Underfloor Heating)
                this.sim.loops.forEach(points => {
                    let waterT = this.sim.waterTemp;
                    points.forEach(p => {
                        const lgx = Math.round((p.x - this.sim.simOffsetX) / simScale);
                        const lgy = Math.round((p.y - this.sim.simOffsetY) / simScale);
                        if (lgx === i && lgy === j) {
                            const Q_pipe = 2.5 * 0.01 * (waterT - nextSlab[idx]);
                            nextSlab[idx] += (subDT * Q_pipe) / C_slab_node;
                            waterT -= Q_pipe * 0.01; 
                        }
                    });
                });

                // 3. Heat Injection from Radiators (Radiative floor coupling)
                for (let k = 0; k < rads.length; k++) {
                    const d = this.sim.distToSegment({ x: wx, y: wy }, { x: rads[k].x1, y: rads[k].y1 }, { x: rads[k].x2, y: rads[k].y2 });
                    if (d < 15) {
                        nextSlab[idx] += (radiatorTemp - nextSlab[idx]) * 0.05;
                    }
                }

                // Surf-Air Heat Exchange (coupling to layer 0 of 3D grid)
                const airT = this.sim.volumetricAirGrid[idx]; // Bottom layer
                const h_total = 8.0; // Combined convection + radiation
                nextSurf[idx] = this.sim.surfaceGrid[idx] + (this.sim.slabGrid[idx] - this.sim.surfaceGrid[idx]) * 0.1 + (airT - this.sim.surfaceGrid[idx]) * (h_total * 0.01 / (C_slab_node*0.15));
            }
        }
        this.sim.slabGrid = nextSlab;
        this.sim.surfaceGrid = nextSurf;
    }

    update3DPhysics(w, h, zL, simScale, outsideTemp, radiatorTemp, elements, roomMask) {
        const grid = this.sim.volumetricAirGrid;
        const vx = this.sim.volVX;
        const vy = this.sim.volVY;
        const vz = this.sim.volVZ;
        const nextGrid = new Float32Array(grid);
        const nextVX = new Float32Array(vx);
        const nextVY = new Float32Array(vy);
        const nextVZ = new Float32Array(vz);

        const dt = 0.2; // Sim time step
        const diff = 0.01; // Thermal diffusion
        const visc = 0.01; // Air viscosity
        const buoyancy = 0.05; // Lift strength

        const rads = elements.filter(e => e.type === 'radiator');

        for (let z = 0; z < zL; z++) {
            for (let j = 0; j < h; j++) {
                for (let i = 0; i < w; i++) {
                    const idx = (z * w * h) + (j * w) + i;
                    const bIdx = j * w + i; // Bottom 2D index
                    if (!roomMask[bIdx]) continue;

                    // 1. Heat Injection & Stratification
                    if (z === 0) {
                        // Conduction from Floor surface
                        nextGrid[idx] += (this.sim.surfaceGrid[bIdx] - grid[idx]) * 0.1;
                    }

                    // Radiators (occupy layers 1 to 4)
                    if (z >= 1 && z <= 4) {
                        const wx = (i * simScale) + this.sim.simOffsetX;
                        const wy = (j * simScale) + this.sim.simOffsetY;
                        for (let k = 0; k < rads.length; k++) {
                            const d = this.sim.distToSegment({ x: wx, y: wy }, { x: rads[k].x1, y: rads[k].y1 }, { x: rads[k].x2, y: rads[k].y2 });
                            if (d < 15) {
                                // Intense convection plume
                                nextGrid[idx] = nextGrid[idx] * 0.7 + radiatorTemp * 0.3;
                                nextVZ[idx] += 1.8 * dt; 
                            }
                        }
                    }

                    // 2. 3D Diffusion (6-neighbor)
                    let lapT = 0, lapVX = 0, lapVY = 0, lapVZ = 0;
                    const neighbors = [
                        [i-1, j, z], [i+1, j, z], [i, j-1, z], [i, j+1, z], [i, j, z-1], [i, j, z+1]
                    ];
                    neighbors.forEach(([nx, ny, nz]) => {
                        if (nx>=0 && nx<w && ny>=0 && ny<h && nz>=0 && nz<zL && roomMask[ny*w+nx]) {
                            const nIdx = (nz * w * h) + (ny * w) + nx;
                            lapT += grid[nIdx] - grid[idx];
                            lapVX += vx[nIdx] - vx[idx];
                            lapVY += vy[nIdx] - vy[idx];
                            lapVZ += vz[nIdx] - vz[idx];
                        } else {
                            // Boundary cooling
                            lapT += outsideTemp - grid[idx];
                        }
                    });
                    nextGrid[idx] += lapT * diff;
                    nextVX[idx] += lapVX * visc;
                    nextVY[idx] += lapVY * visc;
                    nextVZ[idx] += lapVZ * visc;

                    // 3. Buoyancy (Heat rises)
                    const ambient = outsideTemp + 18;
                    nextVZ[idx] += (grid[idx] - ambient) * buoyancy * dt;

                    // 4. Ceiling cooling and rolling
                    if (z === zL - 1) {
                        nextGrid[idx] -= (grid[idx] - outsideTemp) * 0.08; // Ceiling loss
                        nextVZ[idx] *= -0.8; // Bounce and spread
                        // Push velocity outwards when hitting ceiling
                        const dx = (i - w/2) / w;
                        const dy = (j - h/2) / h;
                        nextVX[idx] += dx * 0.5;
                        nextVY[idx] += dy * 0.5;
                    }
                }
            }
        }

        // 5. Advection (Simplified: shift by velocity)
        for (let z = 0; z < zL; z++) {
            for (let j = 0; j < h; j++) {
                for (let i = 0; i < w; i++) {
                    const idx = (z * w * h) + (j * w) + i;
                    if (!roomMask[j*w+i]) continue;
                    
                    const pX = i - nextVX[idx] * dt;
                    const pY = j - nextVY[idx] * dt;
                    const pZ = z - nextVZ[idx] * dt;
                    
                    if (pX >= 0 && pX < w && pY >= 0 && pY < h && pZ >= 0 && pZ < zL) {
                        const iX = Math.floor(pX), iY = Math.floor(pY), iZ = Math.floor(pZ);
                        const sIdx = (iZ * w * h) + (iY * w) + iX;
                        nextGrid[idx] = nextGrid[idx] * 0.9 + grid[sIdx] * 0.1;
                    }
                }
            }
        }

        this.sim.volumetricAirGrid = nextGrid;
        this.sim.volVX = nextVX;
        this.sim.volVY = nextVY;
        this.sim.volVZ = nextVZ;
    }

    updateSimForState(state) {
        if (!state || !state.slabGrid) return;
        const { simW: w, simH: h, simScale, waterTemp, roomMask } = this.sim;
        const totalNodes = w * h;
        
        // Simplified state B update for performance (2D mass + faked 3D for score)
        const dt = 30, timeScale = 40;
        const nextSlab = new Float32Array(state.slabGrid);
        const nextSurf = new Float32Array(state.surfaceGrid);
        
        // Slab update
        for (let i = 0; i < totalNodes; i++) {
            if (roomMask[i]) {
                const Q_to_surf = 0.01 * (state.slabGrid[i] - state.surfaceGrid[i]);
                nextSlab[i] += (dt * timeScale * (-Q_to_surf)) / 3200;
                nextSurf[i] = state.surfaceGrid[i] * 0.9 + state.slabGrid[i] * 0.1;
            }
        }
        
        let statePower = 0;
        state.loops.forEach(points => {
            let waterT = waterTemp;
            points.forEach(p => {
                const gx = Math.round(p.x / simScale), gy = Math.round(p.y / simScale);
                if (gx >= 0 && gx < w && gy >= 0 && gy < h) {
                    const idx = gy * w + gx;
                    const Q = 2.5 * 0.001 * (waterT - nextSlab[idx]) * dt * timeScale;
                    nextSlab[idx] += Q / 3200;
                    waterT -= Q / (83.6 * 2000);
                    if (Q > 0) statePower += Q;
                }
            });
        });
        
        state.slabGrid = nextSlab; 
        state.surfaceGrid = nextSurf;
        state.totalPowerKW = statePower / 1000;
        
        // For score, we use surface + 2 degrees as a proxy for State B's 1.2m air temp
        const proxyAir = new Float32Array(totalNodes);
        for(let i=0; i<totalNodes; i++) proxyAir[i] = nextSurf[i] + 2.0;
        
        state.score = this.calculateDesignScore(proxyAir, state.totalPowerKW, totalNodes, true);
    }

    updateBoilerModulation() {
        if (!this.sim.autoMode) return;
        let zoneAvg = 0, count = 0;
        const zones = this.sim.elements.filter(e => e.type === 'zone');
        if (zones.length === 0) return;
        zones.forEach(z => {
            const gx1 = Math.floor((z.x1 - this.sim.simOffsetX) / this.sim.simScale);
            const gx2 = Math.floor((z.x2 - this.sim.simOffsetX) / this.sim.simScale);
            const gy1 = Math.floor((z.y1 - this.sim.simOffsetY) / this.sim.simScale);
            const gy2 = Math.floor((z.y2 - this.sim.simOffsetY) / this.sim.simScale);
            for(let j = Math.max(0, gy1); j <= Math.min(this.sim.simH-1, gy2); j++) {
                for(let i = Math.max(0, gx1); i <= Math.min(this.sim.simW-1, gx2); i++) {
                    const bIdx = j * this.sim.simW + i;
                    if(this.sim.roomMask[bIdx]) { 
                        // Sample at "thermostat height" (layer 4 ~ 1.2m)
                        const vIdx = (4 * this.sim.simW * this.sim.simH) + bIdx;
                        zoneAvg += this.sim.volumetricAirGrid[vIdx]; 
                        count++; 
                    }
                }
            }
        });
        if (count > 0) {
            const currentTemp = zoneAvg / count;
            const error = this.sim.zoneTargetTemp - currentTemp;
            const targetWater = Math.max(25, Math.min(60, 35 + error * 15));
            this.sim.waterTemp = this.sim.waterTemp * 0.99 + targetWater * 0.01;
            document.getElementById('water-temp').value = this.sim.waterTemp;
            document.getElementById('val-water-temp').textContent = Math.round(this.sim.waterTemp);
        }
    }
}
