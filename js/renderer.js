import { hslToRgb } from './utils.js';

export class Renderer {
    constructor(simulator) {
        this.sim = simulator;
    }

    draw() {
        const { ctx, width, height, compareMode, stateB, volumetricAirGrid, elements } = this.sim;
        
        ctx.clearRect(0, 0, width, height);
        
        if (this.sim.viewMode === '2d') {
            if (compareMode && stateB) {
                const halfW = width / 2;
                
                // Side A
                ctx.save();
                ctx.beginPath(); ctx.rect(0, 0, halfW, height); ctx.clip();
                this.drawSimulation(ctx, elements, volumetricAirGrid, 0);
                ctx.restore();
                
                // Side B
                ctx.save();
                ctx.translate(halfW, 0);
                ctx.beginPath(); ctx.rect(0, 0, halfW, height); ctx.clip();
                this.drawSimulation(ctx, stateB.elements, stateB.volumetricAirGrid, halfW);
                ctx.restore();
                
                // Divider
                ctx.strokeStyle = '#444'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(halfW, 0); ctx.lineTo(halfW, height); ctx.stroke();
            } else {
                this.drawSimulation(ctx, elements, volumetricAirGrid, 0);
            }
        } else { // 3D mode
            this.drawSimulation(ctx, elements, volumetricAirGrid, 0);
        }
        
        this.drawChart();
    }

    drawSimulation(ctx, elements, grid, xOffset) {
        if (this.sim.viewMode === '3d') {
            this.draw3DSimulation(ctx, elements, grid);
            return;
        }
        ctx.save();
        ctx.scale(this.sim.zoom, this.sim.zoom);
        
        // Grid
        ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
        const zw = this.sim.width / this.sim.zoom, zh = this.sim.height / this.sim.zoom;
        for (let x=0; x<zw; x+=this.sim.pxGrid) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,zh); ctx.stroke(); }
        for (let y=0; y<zh; y+=this.sim.pxGrid) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(zw,y); ctx.stroke(); }
        
        if (this.sim.isSimulating) {
            this.drawHeatmapOnCtx(ctx, grid, 4); // Sample layer 4 for 2D draws
            if (this.sim.showFlow) {
                this.drawParticles(ctx);
            }
        }
        
        this.renderElementsOnCtx(ctx, elements);
        if (this.sim.isDrawing) this.drawPreview(ctx);
        ctx.restore();
    }

    renderElementsOnCtx(ctx, elements) {
        elements.forEach(el => {
            const dx = el.x2 - el.x1, dy = el.y2 - el.y1;
            const len = Math.sqrt(dx*dx + dy*dy);
            
            ctx.save();
            if (el.type === 'wall') {
                ctx.lineWidth = 8;
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
                ctx.beginPath(); ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); ctx.stroke();
                ctx.lineWidth = 1;
                ctx.strokeStyle = '#fff';
                ctx.beginPath(); ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); ctx.stroke();
            } else if (el.type === 'window') {
                ctx.lineWidth = 8;
                ctx.strokeStyle = 'rgba(76, 194, 255, 0.2)';
                ctx.beginPath(); ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); ctx.stroke();
                ctx.lineWidth = 2;
                ctx.strokeStyle = '#4cc2ff';
                ctx.beginPath(); ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); ctx.stroke();
            } else if (el.type === 'radiator') {
                ctx.lineWidth = 4;
                ctx.strokeStyle = '#ff3c00';
                ctx.fillStyle = 'rgba(255, 60, 0, 0.3)';
                ctx.beginPath();
                ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2);
                ctx.stroke();
                const count = Math.max(2, Math.floor(len/10));
                for(let k=0; k<=count; k++) {
                    const px = el.x1 + (el.x2-el.x1)*(k/count);
                    const py = el.y1 + (el.y2-el.y1)*(k/count);
                    ctx.beginPath(); ctx.moveTo(px-4, py-4); ctx.lineTo(px+4, py+4); ctx.stroke();
                }
            } else if (el.type === 'door') {
                ctx.lineWidth = 3;
                ctx.strokeStyle = '#8b4513';
                ctx.beginPath(); ctx.moveTo(el.x1, el.y1); ctx.lineTo(el.x2, el.y2); ctx.stroke();
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.arc(el.x1, el.y1, len, Math.atan2(dy, dx), Math.atan2(dy, dx) - Math.PI/2, true);
                ctx.stroke();
            } else if (el.type === 'furniture') {
                const w = el.x2 - el.x1, h = el.y2 - el.y1;
                ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
                ctx.setLineDash([2, 5]);
                ctx.fillRect(el.x1, el.y1, w, h);
                ctx.strokeRect(el.x1, el.y1, w, h);
                ctx.font = '12px serif';
                ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
                ctx.fillText('🛋️', el.x1 + 5, el.y1 + 15);
            } else if (el.type === 'zone') {
                const w = el.x2 - el.x1, h = el.y2 - el.y1;
                ctx.strokeStyle = 'rgba(76, 194, 255, 0.5)';
                ctx.setLineDash([5, 5]);
                ctx.strokeRect(el.x1, el.y1, w, h);
                ctx.fillStyle = 'rgba(76, 194, 255, 0.1)';
                ctx.fillRect(el.x1, el.y1, w, h);
                ctx.font = '10px "Outfit"';
                ctx.fillStyle = 'rgba(76, 194, 255, 0.8)';
                ctx.fillText(`ZONE: ${this.sim.zoneTargetTemp}°C`, el.x1 + 5, el.y1 + 12);
            }
            ctx.restore();
        });

        if (this.sim.showLoops) {
            this.drawLoopsOnCtx(ctx, this.sim.loops);
        }
    }

    drawPreview(ctx) {
        const { startPoint, currentPoint, mode, selectedFurnitureType, zoneTargetTemp } = this.sim;
        if (!startPoint || !currentPoint) return;

        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.globalAlpha = 0.6;

        const dx = currentPoint.x - startPoint.x;
        const dy = currentPoint.y - startPoint.y;
        const len = Math.sqrt(dx * dx + dy * dy);

        if (mode === 'wall') {
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(startPoint.x, startPoint.y); ctx.lineTo(currentPoint.x, currentPoint.y); ctx.stroke();
        } else if (mode === 'window') {
            ctx.strokeStyle = '#4cc2ff'; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.moveTo(startPoint.x, startPoint.y); ctx.lineTo(currentPoint.x, currentPoint.y); ctx.stroke();
        } else if (mode === 'radiator') {
            ctx.strokeStyle = '#ff3c00'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(startPoint.x, startPoint.y); ctx.lineTo(currentPoint.x, currentPoint.y); ctx.stroke();
        } else if (mode === 'room' || mode === 'furniture' || mode === 'zone') {
            const x = Math.min(startPoint.x, currentPoint.x);
            const y = Math.min(startPoint.y, currentPoint.y);
            const w = Math.abs(dx);
            const h = Math.abs(dy);
            
            if (mode === 'zone') {
                ctx.strokeStyle = '#4cc2ff';
                ctx.fillStyle = 'rgba(76, 194, 255, 0.1)';
            } else {
                ctx.strokeStyle = 'rgba(255,255,255,0.5)';
            }
            
            ctx.strokeRect(x, y, w, h);
            if (mode === 'zone') ctx.fillRect(x, y, w, h);

            // Dimension lines for rectangles
            this.drawLabel(ctx, `${(w/100).toFixed(2)}m`, x + w/2, y - 10);
            this.drawLabel(ctx, `${(h/100).toFixed(2)}m`, x + w + 10, y + h/2, true);
        }

        if (mode === 'wall' || mode === 'window' || mode === 'radiator') {
            this.drawLabel(ctx, `${(len/100).toFixed(2)}m`, (startPoint.x + currentPoint.x)/2, (startPoint.y + currentPoint.y)/2 - 10);
        }

        ctx.restore();
    }

    drawLabel(ctx, text, x, y, vertical = false) {
        ctx.save();
        ctx.translate(x, y);
        if (vertical) ctx.rotate(Math.PI / 2);
        ctx.font = 'bold 12px "Cascadia Code", monospace';
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.shadowBlur = 4;
        ctx.shadowColor = '#000';
        ctx.fillText(text, 0, 0);
        ctx.restore();
    }

    drawLoopsOnCtx(ctx, loops) {
        loops.forEach(circuit => {
            if (circuit.length < 2) return;
            ctx.save();
            ctx.shadowBlur = 4;
            for (let i = 0; i < circuit.length - 1; i++) {
                const ratio = i / circuit.length;
                const hue = 15 - (ratio * 40); 
                ctx.beginPath();
                ctx.globalAlpha = 0.5;
                ctx.strokeStyle = `hsl(${hue < 0 ? 360 + hue : hue}, 100%, 55%)`;
                ctx.lineWidth = 3.5;
                ctx.moveTo(circuit[i].x, circuit[i].y);
                ctx.lineTo(circuit[i+1].x, circuit[i+1].y);
                ctx.stroke();
            }
            ctx.restore();
        });
    }

    drawHeatmapOnCtx(ctx, grid, zLayer = 0) {
        if (!grid) return;
        const w = this.sim.simW, h = this.sim.simH;
        const imgData = ctx.createImageData(w, h);
        
        const minT = this.sim.outsideTemp;
        const maxT = Math.max(this.sim.waterTemp + 5, this.sim.radiatorTemp);
        const range = Math.max(1, maxT - minT);

        const zOffset = zLayer * w * h;
        for (let i = 0; i < w * h; i++) {
            const idx = i * 4;
            if (!this.sim.roomMask[i]) {
                imgData.data[idx+3] = 0; // Completely transparent outside
                continue;
            }

            const t = grid[zOffset + i];
            const r = Math.max(0, Math.min(1, (t - minT) / range));
            
            let rgb;
            if (r < 0.8) {
                const hue = (240 - r * 240) / 360; 
                rgb = hslToRgb(hue, 0.8, 0.5);
            } else {
                const intensity = (r - 0.8) / 0.2;
                rgb = [255, Math.floor(200 * intensity), Math.floor(150 * intensity)];
            }
            
            imgData.data[idx] = rgb[0];
            imgData.data[idx+1] = rgb[1];
            imgData.data[idx+2] = rgb[2];
            imgData.data[idx+3] = 140;
        }
        
        if (this.sim.offscreenCanvas.width !== w || this.sim.offscreenCanvas.height !== h) {
            this.sim.offscreenCanvas.width = w;
            this.sim.offscreenCanvas.height = h;
        }
        this.sim.offscreenCtx.putImageData(imgData, 0, 0);
        
        ctx.save();
        ctx.filter = 'blur(4px)';
        ctx.globalAlpha = 0.7;
        ctx.drawImage(this.sim.offscreenCanvas, this.sim.simOffsetX, this.sim.simOffsetY, w * this.sim.simScale, h * this.sim.simScale);
        ctx.restore();
    }

    drawParticles(ctx) {
        if (!this.sim.volumetricAirGrid || this.sim.particles.length === 0) return;
        const w = this.sim.simW, h = this.sim.simH;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 1;
        ctx.lineCap = 'round';

        this.sim.particles.forEach(p => {
            const gx = Math.floor((p.x - this.sim.simOffsetX) / this.sim.simScale);
            const gy = Math.floor((p.y - this.sim.simOffsetY) / this.sim.simScale);
            const gz = Math.min(this.sim.zLayers - 1, Math.floor(p.z / (300 / this.sim.zLayers)));
            const w = this.sim.simW, h = this.sim.simH;
            const bIdx = gy * w + gx;
            const vIdx = (gz * w * h) + bIdx;

            if (gx > 0 && gx < w - 1 && gy > 0 && gy < h - 1 && this.sim.roomMask[bIdx]) {
                // 1. Horizontal flow (based on air temp gradient)
                const dx = (this.sim.volumetricAirGrid[vIdx + 1] - this.sim.volumetricAirGrid[vIdx - 1]);
                const dy = (this.sim.volumetricAirGrid[vIdx + w] - this.sim.volumetricAirGrid[vIdx - w]);
                p.vx = p.vx * 0.9 + dx * 0.1;
                p.vy = p.vy * 0.9 + dy * 0.1;

                // 2. Buoyancy (Hot air rises vigorously)
                const temp = this.sim.volumetricAirGrid[vIdx];
                const ambient = this.sim.outsideTemp + 15;
                const buoyancy = (temp - ambient) * 0.08; // More aggressive lift
                
                // Cooling at ceiling (z > 285) creates a rolling convection effect
                if (p.z > 285) {
                    p.vz -= 0.8;
                    p.vx *= 1.2; p.vy *= 1.2; // Push air outwards at ceiling
                } else {
                    p.vz = p.vz * 0.94 + buoyancy;
                }

                p.x += p.vx * 0.6;
                p.y += p.vy * 0.6;
                p.z += p.vz;
            }

            p.age++;
            if (p.x < 0 || p.x > this.sim.width || p.y < 0 || p.y > this.sim.height || p.age > 100 || !this.sim.roomMask[bIdx]) {
                p.x = Math.random() * this.sim.width;
                p.y = Math.random() * this.sim.height;
                p.age = 0;
            }
        });
        ctx.restore();
    }

    project3D(x, y, z) {
        const cx = this.sim.width / 2, cy = this.sim.height / 2;
        const rot = this.sim.viewRotation;
        
        // Translate to center for rotation
        const rx_rel = x - cx;
        const ry_rel = y - cy;
        
        // Rotate around center
        const rotatedX = rx_rel * Math.cos(rot) - ry_rel * Math.sin(rot);
        const rotatedY = rx_rel * Math.sin(rot) + ry_rel * Math.cos(rot);
        
        // Apply isometric projection logic
        const px = (rotatedX - rotatedY) * Math.cos(Math.PI / 6);
        const py = (rotatedX + rotatedY) * Math.sin(Math.PI / 6) * this.sim.viewTilt - (z * 0.5);
        
        return { x: px + cx, y: py + cy * 0.8 };
    }

    draw3DSimulation(ctx, elements, grid) {
        if (this.sim.isSimulating) {
            this.draw3DGroundPlane(ctx);
            if (grid) this.drawVoxels(ctx, grid);
        } else {
            ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
            const step = 40;
            for(let x=0; x<this.sim.width; x+=step) {
                const p1 = this.project3D(x, 0, 0), p2 = this.project3D(x, this.sim.height, 0);
                ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
            }
            for(let y=0; y<this.sim.height; y+=step) {
                const p1 = this.project3D(0, y, 0), p2 = this.project3D(this.sim.width, y, 0);
                ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
            }
        }

        elements.forEach(el => {
            let zBase = 0;
            let zTop = 300; // Default wall height 3m

            if (el.type === 'window') {
                zBase = 100; // Starts at 1m
                zTop = 200;  // Ends at 2m
            } else if (el.type === 'radiator') {
                zBase = 20;  // Starts at 0.2m
                zTop = 100;  // Ends at 1m
            } else if (el.type === 'door') {
                zBase = 0;
                zTop = 210;  // Standard door 2.1m
            }

            const p1_0 = this.project3D(el.x1, el.y1, zBase);
            const p2_0 = this.project3D(el.x2, el.y2, zBase);
            const p1_h = this.project3D(el.x1, el.y1, zTop);
            const p2_h = this.project3D(el.x2, el.y2, zTop);

            ctx.beginPath();
            if (el.type === 'wall' || el.type === 'window' || el.type === 'door') {
                if (el.type === 'window') {
                    ctx.strokeStyle = 'rgba(76, 194, 255, 0.8)';
                    ctx.lineWidth = 2;
                } else if (el.type === 'door') {
                    ctx.strokeStyle = 'rgba(139, 69, 19, 0.6)';
                    ctx.lineWidth = 2;
                } else {
                    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
                    ctx.lineWidth = 1.5;
                }
                
                // Vertical pillars
                ctx.moveTo(p1_0.x, p1_0.y); ctx.lineTo(p1_h.x, p1_h.y);
                ctx.moveTo(p2_0.x, p2_0.y); ctx.lineTo(p2_h.x, p2_h.y);
                // Top and bottom rails
                ctx.moveTo(p1_h.x, p1_h.y); ctx.lineTo(p2_h.x, p2_h.y);
                ctx.moveTo(p1_0.x, p1_0.y); ctx.lineTo(p2_0.x, p2_0.y);
                
                if (el.type === 'window') {
                    ctx.globalAlpha = 0.2; ctx.fillStyle = '#4cc2ff';
                    ctx.beginPath(); ctx.moveTo(p1_0.x, p1_0.y); ctx.lineTo(p1_h.x, p1_h.y); ctx.lineTo(p2_h.x, p2_h.y); ctx.lineTo(p2_0.x, p2_0.y); ctx.fill();
                    ctx.globalAlpha = 1.0;
                }
                ctx.stroke();
            } else if (el.type === 'radiator') {
                 ctx.strokeStyle = '#ff3c00'; ctx.lineWidth = 3;
                 // Draw radiator as a panel
                 ctx.moveTo(p1_0.x, p1_0.y); ctx.lineTo(p1_h.x, p1_h.y);
                 ctx.lineTo(p2_h.x, p2_h.y); ctx.lineTo(p2_0.x, p2_0.y);
                 ctx.closestPath?.() || ctx.lineTo(p1_0.x, p1_0.y);
                 ctx.stroke();
                 ctx.globalAlpha = 0.2; ctx.fillStyle = '#ff3c00'; ctx.fill(); ctx.globalAlpha = 1.0;
            }
        });

        if (this.sim.showLoops && this.sim.isSimulating) {
            this.draw3DHeatingLoops(ctx);
        }

        if (this.sim.showFlow) {
            const w = this.sim.simW;
            const h = this.sim.simH;
            
            this.sim.particles.forEach(p => {
                const gx = Math.floor((p.x - this.sim.simOffsetX) / this.sim.simScale);
                const gy = Math.floor((p.y - this.sim.simOffsetY) / this.sim.simScale);
                const gz = Math.min(this.sim.zLayers - 1, Math.floor(p.z / (300 / this.sim.zLayers)));
                const w = this.sim.simW, h = this.sim.simH;
                const bIdx = gy * w + gx;
                const vIdx = (gz * w * h) + bIdx;

                if (gx > 0 && gx < w - 1 && gy > 0 && gy < h - 1 && this.sim.roomMask[bIdx]) {
                    // 1. Horizontal flow (based on air temp gradient)
                    const dx = (this.sim.volumetricAirGrid[vIdx + 1] - this.sim.volumetricAirGrid[vIdx - 1]);
                    const dy = (this.sim.volumetricAirGrid[vIdx + w] - this.sim.volumetricAirGrid[vIdx - w]);
                    p.vx = p.vx * 0.9 + dx * 0.1;
                    p.vy = p.vy * 0.9 + dy * 0.1;

                    // 2. Buoyancy (Hot air rises vigorously)
                    const temp = this.sim.volumetricAirGrid[vIdx];
                    const ambient = this.sim.outsideTemp + 15;
                    const buoyancy = (temp - ambient) * 0.08; // More aggressive lift
                    
                    // Cooling at ceiling (z > 285) creates a rolling convection effect
                    if (p.z > 285) {
                        p.vz -= 0.8;
                        p.vx *= 1.2; p.vy *= 1.2; // Push air outwards at ceiling
                    } else {
                        p.vz = p.vz * 0.94 + buoyancy;
                    }

                    p.x += p.vx * 0.6;
                    p.y += p.vy * 0.6;
                    p.z += p.vz;
                }

                const p3d = this.project3D(p.x, p.y, p.z);
                const alpha = 0.3 + (p.z / 300) * 0.5;
                ctx.fillStyle = `rgba(255,255,255, ${alpha})`;
                ctx.beginPath(); ctx.arc(p3d.x, p3d.y, 1.2, 0, Math.PI*2); ctx.fill();

                p.x += (this.sim.volVX[vIdx] || 0) * 10;
                p.y += (this.sim.volVY[vIdx] || 0) * 10;
                p.z += (this.sim.volVZ[vIdx] || 0) * 10;
                p.age++;

                if (p.age > 400 || p.z > 300 || p.z < 0 || p.x < 0 || p.x > this.sim.width || p.y < 0 || p.y > this.sim.height) {
                    p.x = Math.random() * this.sim.width;
                    p.y = Math.random() * this.sim.height;
                    p.z = Math.random() * 10;
                    p.age = 0;
                }
            });
        }
        ctx.restore();
    }

    drawVoxels(ctx, grid) {
        const step = 8; // Halved resolution for performance
        const zStep = 24; 
        const nodeSize = 72; // Increased to cover larger gaps
        const nodeHeight = 22; 
        
        const rot = this.sim.viewRotation;
        
        // Depth Sorting: We want to render in increasing order of (rotatedX + rotatedY)
        // rotatedX + rotatedY = rx_rel * (cos + sin) + ry_rel * (cos - sin)
        const iDir = Math.cos(rot) + Math.sin(rot);
        const jDir = Math.cos(rot) - Math.sin(rot);
        
        let iStart, iEnd, iStep;
        let jStart, jEnd, jStep;
        
        if (iDir > 0) { iStart = 0; iEnd = this.sim.simW; iStep = step; }
        else { iStart = this.sim.simW - 1; iEnd = -1; iStep = -step; }
        
        if (jDir > 0) { jStart = 0; jEnd = this.sim.simH; jStep = step; }
        else { jStart = this.sim.simH - 1; jEnd = -1; jStep = -step; }

        for (let j = jStart; jStep > 0 ? j < jEnd : j > jEnd; j += jStep) {
            for (let i = iStart; iStep > 0 ? i < iEnd : i > iEnd; i += iStep) {
                const idx = j * this.sim.simW + i;
                if (!this.sim.roomMask[idx]) continue;

                for (let z = 0; z <= 300; z += zStep) {
                    const zProgress = z / 300;
                    const zLIdx = Math.min(this.sim.zLayers - 1, Math.floor(zProgress * this.sim.zLayers));
                    const vIdx = (zLIdx * this.sim.simW * this.sim.simH) + idx;
                    const t = grid[vIdx];

                    const p3d = this.project3D(i * this.sim.simScale + this.sim.simOffsetX, j * this.sim.simScale + this.sim.simOffsetY, z);
                    const maxT = Math.max(this.sim.waterTemp + 5, this.sim.radiatorTemp);
                    const range = Math.max(1, maxT - this.sim.outsideTemp);
                    const r = Math.max(0, Math.min(1, (t - this.sim.outsideTemp) / range));
                    
                    // Capacity based on temperature (Hotter air = more vibrant/dense)
                    const life = Math.max(0.04, r * 0.22);
                    const alpha = life * (0.4 + zProgress * 0.6); // Slightly more opaque at ceiling
                    
                    ctx.fillStyle = `hsla(${240 - r * 240}, 100%, 50%, ${alpha})`;
                    // Draw slightly wider/taller than the step distance to ensure solid overlap
                    ctx.fillRect(p3d.x - nodeSize/2, p3d.y - nodeHeight/2, nodeSize, nodeHeight);
                }
            }
        }
    }

    draw3DGroundPlane(ctx) {
        const step = 20; // Resolution of the ground plane
        const w = this.sim.simW, h = this.sim.simH;
        const grid = this.sim.surfaceGrid;
        if (!grid) return;

        const minT = this.sim.outsideTemp;
        const maxT = Math.max(this.sim.waterTemp + 5, this.sim.radiatorTemp);
        const range = Math.max(1, maxT - minT);

        for (let j = 0; j < h; j += step / this.sim.simScale) {
            for (let i = 0; i < w; i += step / this.sim.simScale) {
                const idx = Math.floor(j) * w + Math.floor(i);
                if (!this.sim.roomMask[idx]) continue;

                const t = grid[idx];
                const r = Math.max(0, Math.min(1, (t - minT) / range));
                
                // Project 4 corners of a ground tile
                const p1 = this.project3D(i * this.sim.simScale + this.sim.simOffsetX, j * this.sim.simScale + this.sim.simOffsetY, 0);
                const p2 = this.project3D((i + step/this.sim.simScale) * this.sim.simScale + this.sim.simOffsetX, j * this.sim.simScale + this.sim.simOffsetY, 0);
                const p3 = this.project3D((i + step/this.sim.simScale) * this.sim.simScale + this.sim.simOffsetX, (j + step/this.sim.simScale) * this.sim.simScale + this.sim.simOffsetY, 0);
                const p4 = this.project3D(i * this.sim.simScale + this.sim.simOffsetX, (j + step/this.sim.simScale) * this.sim.simScale + this.sim.simOffsetY, 0);

                ctx.fillStyle = `hsla(${240 - r * 240}, 100%, 50%, 0.4)`;
                ctx.beginPath();
                ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
                ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
                ctx.closePath();
                ctx.fill();
            }
        }
    }

    draw3DHeatingLoops(ctx) {
        this.sim.loops.forEach(circuit => {
            if (circuit.length < 2) return;
            ctx.save();
            ctx.lineWidth = 2;
            ctx.globalAlpha = 0.6;
            ctx.beginPath();
            const pStart = this.project3D(circuit[0].x, circuit[0].y, 0);
            ctx.moveTo(pStart.x, pStart.y);
            
            for (let i = 1; i < circuit.length; i++) {
                const p = this.project3D(circuit[i].x, circuit[i].y, 0);
                const ratio = i / circuit.length;
                const hue = 15 - (ratio * 40);
                ctx.strokeStyle = `hsl(${hue < 0 ? 360 + hue : hue}, 100%, 55%)`;
                ctx.lineTo(p.x, p.y);
                // We draw in segments to allow gradient
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(p.x, p.y);
            }
            ctx.restore();
        });
    }

    drawProbeChart(slab, surf, air, ceiling) {
        const cCanvas = document.getElementById('probe-chart');
        if (!cCanvas) return;
        const ctx = cCanvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const w = cCanvas.width / dpr, h = cCanvas.height / dpr;
        ctx.setTransform(1,0,0,1,0,0); ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        const temps = [slab, surf, air, ceiling];
        const min = Math.min(...temps, 15) - 2;
        const max = Math.max(...temps, 25) + 2;
        const range = max - min;

        const getX = (t) => ((t - min) / range) * w;
        
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.beginPath();
        for (let t = Math.ceil(min); t <= max; t += 5) {
            const x = getX(t);
            ctx.moveTo(x, 0); ctx.lineTo(x, h);
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.strokeStyle = '#4cc2ff';
        ctx.lineWidth = 2;
        ctx.moveTo(getX(slab), h);
        ctx.lineTo(getX(surf), h * 0.8);
        ctx.lineTo(getX(air), h * 0.4);
        ctx.lineTo(getX(ceiling), 0);
        ctx.stroke();

        [slab, surf, air].forEach((t, i) => {
            const y = [h, h * 0.8, h * 0.4][i];
            ctx.fillStyle = '#4cc2ff';
            ctx.beginPath(); ctx.arc(getX(t), y, 3, 0, Math.PI * 2); ctx.fill();
        });
    }

    drawChart() {
        const cCanvas = document.getElementById('sim-chart');
        if (!cCanvas || this.sim.perfHistory.length < 2) return;
        const ctx = cCanvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const w = cCanvas.width / dpr, h = cCanvas.height / dpr;
        ctx.setTransform(1,0,0,1,0,0); ctx.scale(dpr, dpr);
        ctx.clearRect(0,0,w,h);
        ctx.beginPath(); ctx.strokeStyle = '#4cc2ff'; ctx.lineWidth = 1.5;
        const min = Math.min(...this.sim.perfHistory, 15), max = Math.max(...this.sim.perfHistory, 25);
        this.sim.perfHistory.forEach((t, i) => {
            const x = (i/250)*w, y = h - ((t-min)/(max-min || 1))*h;
            if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
        });
        ctx.stroke();
    }
}
