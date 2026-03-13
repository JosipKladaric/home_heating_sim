/**
 * ThermaFlow - High Quality Underfloor Heating Simulator
 * Highly Robust Interaction Engine
 */

class HeatSimulator {
    constructor() {
        this.canvas = document.getElementById('main-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.host = document.getElementById('canvas-host');
        
        // Simulation State
        this.mode = 'wall';
        this.elements = [];
        this.loops = [];
        this.rooms = [];
        this.zoom = 1.0;
        this.isDrawing = false;
        
        // Settings
        this.waterTemp = 45;
        this.outsideTemp = 0;
        this.pipeSpacing = 0.15;
        this.insulationFloor = 0.10;
        this.insulationWall = 0.15;
        this.finishResistance = 0.01;
        
        this.pxPerMeter = 100;
        this.gridSize = 0.1;
        this.pxGrid = this.pxPerMeter * this.gridSize;
        
        // Measurements
        this.width = 0;
        this.height = 0;
        
        // Thermal Grids
        this.isSimulating = false;
        this.simGrid = null;
        this.airGrid = null;
        this.perfHistory = [];
        
        this.init();
        this.startLoop();
    }

    init() {
        this.resize();
        window.addEventListener('resize', () => this.resize());
        
        // Tool Selection
        document.querySelectorAll('.tool-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.mode = btn.id.replace('tool-', '');
            });
        });

        // Mouse Handlers
        this.canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
        window.addEventListener('mousemove', (e) => this.onMouseMove(e));
        window.addEventListener('mouseup', (e) => this.onMouseUp(e));

        // Control Bindings
        const bind = (id, prop, scale = 1, unit = '') => {
            const el = document.getElementById(id);
            const val = document.getElementById(`val-${id}`);
            if (!el) return;
            el.addEventListener('input', e => {
                this[prop] = parseFloat(e.target.value) / scale;
                if (val) val.textContent = e.target.value;
            });
        };

        bind('water-temp', 'waterTemp', 1);
        bind('outside-temp', 'outsideTemp', 1);
        bind('insulation-floor', 'insulationFloor', 100);
        bind('insulation-wall', 'insulationWall', 100);

        document.getElementById('pipe-spacing')?.addEventListener('change', e => {
            this.pipeSpacing = parseInt(e.target.value) / 100;
        });

        document.getElementById('floor-finish')?.addEventListener('change', e => {
            const map = { tiles: 0.01, wood: 0.1, carpet: 0.15 };
            this.finishResistance = map[e.target.value] || 0.01;
        });

        // Botton Actions
        document.getElementById('btn-generate-loops')?.addEventListener('click', () => this.generateLoops());
        document.getElementById('btn-run-sim')?.addEventListener('click', () => this.toggleSim());
        document.getElementById('zoom-in')?.addEventListener('click', () => this.zoom *= 1.25);
        document.getElementById('zoom-out')?.addEventListener('click', () => this.zoom /= 1.25);
        document.getElementById('btn-reset')?.addEventListener('click', () => { this.elements = []; this.loops = []; this.isSimulating = false; });
        document.getElementById('btn-save')?.addEventListener('click', () => { localStorage.setItem('tf_data', JSON.stringify(this.elements)); alert("Saved"); });
        document.getElementById('btn-load')?.addEventListener('click', () => { const data = localStorage.getItem('tf_data'); if (data) { this.elements = JSON.parse(data); alert("Loaded"); } });
    }

    resize() {
        const dpr = window.devicePixelRatio || 1;
        const rect = this.host.getBoundingClientRect();
        if (rect.width < 5 || rect.height < 5) return;

        this.width = rect.width;
        this.height = rect.height;

        this.canvas.width = rect.width * dpr;
        this.canvas.height = rect.height * dpr;
        this.canvas.style.width = `${rect.width}px`;
        this.canvas.style.height = `${rect.height}px`;

        this.ctx.setTransform(1,0,0,1,0,0);
        this.ctx.scale(dpr, dpr);
    }

    getPos(e) {
        const rect = this.canvas.getBoundingClientRect();
        return {
            x: (e.clientX - rect.left) / this.zoom,
            y: (e.clientY - rect.top) / this.zoom
        };
    }

    onMouseDown(e) {
        this.isDrawing = true;
        const p = this.getPos(e);
        this.startPoint = {
            x: Math.round(p.x / this.pxGrid) * this.pxGrid,
            y: Math.round(p.y / this.pxGrid) * this.pxGrid
        };
        this.currentPoint = { ...this.startPoint };
    }

    onMouseMove(e) {
        const p = this.getPos(e);
        if (this.isDrawing) {
            this.currentPoint = {
                x: Math.round(p.x / this.pxGrid) * this.pxGrid,
                y: Math.round(p.y / this.pxGrid) * this.pxGrid
            };
        }
        
        // Cursor Update
        const mX = (p.x / 100).toFixed(2);
        const mY = (p.y / 100).toFixed(2);
        let temp = "---";
        if (this.isSimulating && this.airGrid) {
            const gx = Math.round(p.x / this.pxGrid);
            const gy = Math.round(p.y / this.pxGrid);
            if (gx >= 0 && gx < this.simW && gy >= 0 && gy < this.simH) {
                temp = this.airGrid[gy * this.simW + gx].toFixed(1);
            }
        }
        document.getElementById('cursor-info').textContent = `${temp}°C (x: ${mX}m, y: ${mY}m)`;
    }

    onMouseUp() {
        if (!this.isDrawing) return;
        this.isDrawing = false;
        
        if (this.mode === 'eraser') {
            this.elements = this.elements.filter(el => {
                const l2 = (el.x1-el.x2)**2 + (el.y1-el.y2)**2;
                const t = Math.max(0, Math.min(1, ((this.currentPoint.x-el.x1)*(el.x2-el.x1) + (this.currentPoint.y-el.y1)*(el.y2-el.y1)) / (l2 || 1)));
                const d = Math.sqrt((this.currentPoint.x-(el.x1 + t*(el.x2-el.x1)))**2 + (this.currentPoint.y-(el.y1 + t*(el.y2-el.y1)))**2);
                return d > 15;
            });
        } else if (this.mode === 'room') {
            const x1 = Math.min(this.startPoint.x, this.currentPoint.x);
            const x2 = Math.max(this.startPoint.x, this.currentPoint.x);
            const y1 = Math.min(this.startPoint.y, this.currentPoint.y);
            const y2 = Math.max(this.startPoint.y, this.currentPoint.y);
            
            if (x2-x1 > 5 && y2-y1 > 5) {
                this.elements.push({ type: 'wall', x1: x1, y1: y1, x2: x2, y2: y1 });
                this.elements.push({ type: 'wall', x1: x2, y1: y1, x2: x2, y2: y2 });
                this.elements.push({ type: 'wall', x1: x2, y1: y2, x2: x1, y2: y2 });
                this.elements.push({ type: 'wall', x1: x1, y1: y2, x2: x1, y2: y1 });
            }
        } else {
            if (Math.abs(this.startPoint.x - this.currentPoint.x) > 5 || Math.abs(this.startPoint.y - this.currentPoint.y) > 5) {
                this.elements.push({ type: this.mode, x1: this.startPoint.x, y1: this.startPoint.y, x2: this.currentPoint.x, y2: this.currentPoint.y });
            }
        }
    }

    plotLine(x0, y0, x1, y1, cb) {
        let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
        let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        while (true) {
            cb(x0, y0);
            if (x0 === x1 && y0 === y1) break;
            let e2 = 2 * err;
            if (e2 >= dy) { err += dy; x0 += sx; }
            if (e2 <= dx) { err += dx; y0 += sy; }
        }
    }

    generateLoops() {
        const w = Math.ceil(this.width / this.pxGrid), h = Math.ceil(this.height / this.pxGrid);
        if (this.elements.filter(e => e.type==='wall').length < 3) return;
        
        const coll = new Uint8Array(w * h);
        this.elements.filter(e => e.type==='wall').forEach(el => {
            this.plotLine(Math.round(el.x1/this.pxGrid), Math.round(el.y1/this.pxGrid), Math.round(el.x2/this.pxGrid), Math.round(el.y2/this.pxGrid), (x,y) => {
                if (x>=0 && x<w && y>=0 && y<h) coll[y*w+x] = 1;
            });
        });

        // Flood fill to find exterior
        const ext = new Uint8Array(w * h);
        const stack = [[0,0]]; ext[0] = 1;
        while(stack.length > 0) {
            const [cx,cy] = stack.pop();
            [[cx+1,cy],[cx-1,cy],[cx,cy+1],[cx,cy-1]].forEach(([nx,ny]) => {
                if(nx>=0 && nx<w && ny>=0 && ny<h && !coll[ny*w+nx] && !ext[ny*w+nx]) { ext[ny*w+nx]=1; stack.push([nx,ny]); }
            });
        }

        // Identify internal rooms
        const roomMap = new Int16Array(w * h).fill(-1);
        let roomCount = 0;
        const rooms = [];
        
        for (let i = 0; i < w * h; i++) {
            if (coll[i] === 0 && ext[i] === 0 && roomMap[i] === -1) {
                const roomCells = [];
                const rStack = [[i % w, Math.floor(i / w)]];
                roomMap[i] = roomCount;
                while (rStack.length > 0) {
                    const [rx, ry] = rStack.pop();
                    roomCells.push({x: rx, y: ry});
                    [[rx+1,ry],[rx-1,ry],[rx,ry+1],[rx,ry-1]].forEach(([nx,ny]) => {
                        const nIdx = ny * w + nx;
                        if (nx>=0 && nx<w && ny>=0 && ny<h && coll[nIdx]===0 && ext[nIdx]===0 && roomMap[nIdx]===-1) {
                            roomMap[nIdx] = roomCount;
                            rStack.push([nx, ny]);
                        }
                    });
                }
                rooms.push(roomCells);
                roomCount++;
            }
        }

        const sp = Math.max(1, Math.round(this.pipeSpacing / 0.1));
        this.loops = []; 
        let totalLength = 0;

        rooms.forEach((cells) => {
            let minX = w, maxX = 0, minY = h, maxY = 0;
            const rMask = new Uint8Array(w * h);
            cells.forEach(c => {
                minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x);
                minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y);
                rMask[c.y * w + c.x] = 1;
            });

            // 1. Inward Spiral (Flow)
            const inward = [];
            let il = minX, ir = maxX, it = minY, ib = maxY;
            while (il <= ir && it <= ib) {
                // Top
                for (let x = il; x <= ir; x++) if(rMask[it * w + x]) inward.push({x: x * this.pxGrid, y: it * this.pxGrid});
                // Right
                for (let y = it + 1; y <= ib; y++) if(rMask[y * w + ir]) inward.push({x: ir * this.pxGrid, y: y * this.pxGrid});
                // Bottom
                if (it < ib) {
                    for (let x = ir - 1; x >= il; x--) if(rMask[ib * w + x]) inward.push({x: x * this.pxGrid, y: ib * this.pxGrid});
                }
                // Left
                if (il < ir) {
                    for (let y = ib - 1; y >= it + sp * 2; y--) if(rMask[y * w + il]) inward.push({x: il * this.pxGrid, y: y * this.pxGrid});
                }
                il += sp * 2; ir -= sp * 2; it += sp * 2; ib -= sp * 2;
            }

            // 2. Outward Spiral (Return) in the gaps
            const outward = [];
            let ol = minX + sp, or = maxX - sp, ot = minY + sp, ob = maxY - sp;
            while (ol <= or && ot <= ob) {
                // Top
                for (let x = ol; x <= or; x++) if(rMask[ot * w + x]) outward.push({x: x * this.pxGrid, y: ot * this.pxGrid});
                // Right
                for (let y = ot + 1; y <= ob; y++) if(rMask[y * w + or]) outward.push({x: or * this.pxGrid, y: y * this.pxGrid});
                // Bottom
                if (ot < ob) {
                    for (let x = or - 1; x >= ol; x--) if(rMask[ob * w + x]) outward.push({x: x * this.pxGrid, y: ob * this.pxGrid});
                }
                // Left
                if (ol < or) {
                    for (let y = ob - 1; y >= ot + sp * 2; y--) if(rMask[y * w + ol]) outward.push({x: ol * this.pxGrid, y: y * this.pxGrid});
                }
                ol += sp * 2; or -= sp * 2; ot += sp * 2; ob -= sp * 2;
            }

            // Connection at the center
            const circuit = [...inward, ...outward.reverse()];
            
            if (circuit.length > 2) {
                this.loops.push(circuit);
                totalLength += (circuit.length * 0.1);
            }
        });

        this.rooms = rooms; // Store rooms for sim masking
        document.getElementById('stat-length').textContent = `${totalLength.toFixed(1)} m`;
    }

    toggleSim() {
        this.isSimulating = !this.isSimulating;
        const btn = document.getElementById('btn-run-sim');
        if (btn) btn.textContent = this.isSimulating ? 'Stop Simulation' : 'Run Simulation';
        if (this.isSimulating) {
            this.simW = Math.ceil(this.width / this.pxGrid);
            this.simH = Math.ceil(this.height / this.pxGrid);
            this.simGrid = new Float32Array(this.simW * this.simH).fill(this.outsideTemp + 18);
            this.airGrid = new Float32Array(this.simW * this.simH).fill(this.outsideTemp + 18);
            this.perfHistory = [];
        }
    }
    updateSim() {
        if (!this.isSimulating || !this.simGrid) return;
        const w = this.simW, h = this.simH, totalNodes = w * h;
        const nextG = new Float32Array(this.simGrid);
        const nextA = new Float32Array(this.airGrid);

        // Calculate Room Mask (Once per session or on room change)
        if (!this.roomMask || this.roomMask.length !== totalNodes) {
            this.roomMask = new Uint8Array(totalNodes);
            if (this.rooms) {
                this.rooms.forEach(room => {
                room.forEach(cell => {
                    const idx = cell.y * w + cell.x;
                    if (idx < totalNodes) this.roomMask[idx] = 1;
                });
            });
        }
    }

        const dx = 0.1;
        const dt = 60; // 1 minute steps
        const C_node = 2400; // J/K per 10cm concrete node
        const k_concrete = 1.8;
        
        // Time Acceleration Factor (for visual simulation)
        const timeScale = 40; 
        
        const U_pipe = 1 / (0.05 / k_concrete + this.finishResistance);
        const C_water_seg = 83.6; // J/K

        // 1. Structural Diffusion & Masked Boundary Logic
        for (let j = 1; j < h - 1; j++) {
            for (let i = 1; i < w - 1; i++) {
                const idx = j * w + i;
                
                if (this.roomMask[idx] === 0) {
                    nextG[idx] = this.outsideTemp;
                    nextA[idx] = this.outsideTemp;
                    continue;
                }

                let laplacian = (this.simGrid[idx - 1] + this.simGrid[idx + 1] + this.simGrid[idx - w] + this.simGrid[idx + w] - 4 * this.simGrid[idx]);
                let delta = (k_concrete * 0.01 * dt * timeScale * laplacian) / (0.1 * C_node);
                
                // Perimeter Loss (only for nodes actually touching walls/windows)
                const boundary = this.isAtWall(i, j);
                if (boundary) {
                    const U = (boundary === 'window') ? 2.8 : (1 / (this.insulationWall / 0.035 + 0.3));
                    delta -= (U * (dx * 2.5) * (this.simGrid[idx] - this.outsideTemp) * dt * timeScale * 0.2) / C_node;
                } else {
                    // Downward loss
                    const R_floor = (this.insulationFloor / 0.035) + 0.6;
                    delta -= ((1/R_floor) * 0.01 * (this.simGrid[idx] - this.outsideTemp) * dt * timeScale * 0.1) / C_node;
                }

                nextG[idx] = Math.max(this.outsideTemp - 2, Math.min(80, this.simGrid[idx] + delta));
            }
        }
        
        // 2. Pipe Circuits (Heat Input)
        this.loops.forEach(points => {
            let waterT = this.waterTemp;
            points.forEach(p => {
                const gx = Math.round(p.x / this.pxGrid), gy = Math.round(p.y / this.pxGrid);
                if (gx >= 0 && gx < w && gy >= 0 && gy < h) {
                    const idx = gy * w + gx;
                    const pipeArea = 0.006; 
                    const Q = U_pipe * pipeArea * (waterT - this.simGrid[idx]) * dt * timeScale;
                    
                    nextG[idx] = Math.min(this.waterTemp, nextG[idx] + (Q / C_node));
                    waterT -= Q / (C_water_seg * 10);
                }
            });
        });

        // 3. Air Convection (Internal Only)
        const C_air = 30.15; 
        for (let i = 0; i < totalNodes; i++) {
            if (this.roomMask[i] === 1) {
                const dT = Math.abs(nextG[i] - this.airGrid[i]);
                const h_c = 2.0 * Math.pow(dT + 0.1, 0.25);
                const Q_conv = h_c * 0.01 * (nextG[i] - this.airGrid[i]) * dt * timeScale;
                
                nextA[i] = Math.max(this.outsideTemp, Math.min(45, this.airGrid[i] + (Q_conv / C_air)));
            }
        }
        
        this.simGrid = nextG; this.airGrid = nextA;
        
        // 4. Global Stats
        let s = 0, count = 0;
        for (let i = 0; i < totalNodes; i++) {
            if (this.roomMask[i] === 1) {
                s += this.airGrid[i]; count++;
            }
        }
        const avg = count > 0 ? s / count : this.outsideTemp;
        document.getElementById('stat-avg-temp').textContent = `${avg.toFixed(1)} °C`;
        document.getElementById('h-ambient').textContent = `${avg.toFixed(1)}°C`;
        this.perfHistory.push(avg);
        if (this.perfHistory.length > 250) this.perfHistory.shift();
    }

    isAtWall(gx, gy) {
        const x = gx * this.pxGrid, y = gy * this.pxGrid;
        const threshold = 15;
        let found = null;
        for (const el of this.elements) {
            const d = this.distToSegment({x, y}, {x: el.x1, y: el.y1}, {x: el.x2, y: el.y2});
            if (d < threshold) {
                if (el.type === 'window') return 'window';
                found = el.type;
            }
        }
        return found;
    }

    distToSegment(p, v, w) {
        const l2 = (v.x-w.x)**2 + (v.y-w.y)**2;
        if (l2 === 0) return Math.sqrt((p.x-v.x)**2 + (p.y-v.y)**2);
        let t = ((p.x-v.x)*(w.x-v.x) + (p.y-v.y)*(w.y-v.y)) / l2;
        t = Math.max(0, Math.min(1, t));
        return Math.sqrt((p.x - (v.x + t*(w.x-v.x)))**2 + (p.y - (v.y + t*(w.y-v.y)))**2);
    }

    drawChart() {
        const cCanvas = document.getElementById('sim-chart');
        if (!cCanvas || this.perfHistory.length < 2) return;
        const ctx = cCanvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const w = cCanvas.width / dpr, h = cCanvas.height / dpr;
        ctx.setTransform(1,0,0,1,0,0); ctx.scale(dpr, dpr);
        ctx.clearRect(0,0,w,h);
        ctx.beginPath(); ctx.strokeStyle = '#4cc2ff'; ctx.lineWidth = 1.5;
        const min = Math.min(...this.perfHistory, 15), max = Math.max(...this.perfHistory, 25);
        this.perfHistory.forEach((t, i) => {
            const x = (i/250)*w, y = h - ((t-min)/(max-min || 1))*h;
            if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
        });
        ctx.stroke();
    }

    startLoop() {
        const loop = () => {
            if (this.width === 0) this.resize();
            if (this.width > 0) {
                this.ctx.clearRect(0,0,this.width, this.height);
                this.ctx.save();
                this.ctx.scale(this.zoom, this.zoom);
                
                // Grid
                this.ctx.strokeStyle = '#222'; this.ctx.lineWidth = 1;
                const zw = this.width / this.zoom, zh = this.height / this.zoom;
                for (let x=0; x<zw; x+=this.pxGrid) { this.ctx.beginPath(); this.ctx.moveTo(x,0); this.ctx.lineTo(x,zh); this.ctx.stroke(); }
                for (let y=0; y<zh; y+=this.pxGrid) { this.ctx.beginPath(); this.ctx.moveTo(0,y); this.ctx.lineTo(zw,y); this.ctx.stroke(); }
                
                if (this.isSimulating) { this.updateSim(); this.drawHeatmap(); }
                
                // Elements (Walls, Windows)
                this.elements.forEach(el => {
                    this.ctx.beginPath(); this.ctx.moveTo(el.x1, el.y1); this.ctx.lineTo(el.x2, el.y2);
                    this.ctx.strokeStyle = el.type==='wall'?'#fff':(el.type==='window'?'#4cc2ff':'#8b4513');
                    this.ctx.lineWidth = el.type==='wall'?6:4; this.ctx.stroke();
                });

                // Room Labels
                if (this.loops.length > 0) {
                    this.ctx.font = '600 12px "Outfit"'; this.ctx.textAlign = 'center'; this.ctx.fillStyle = 'rgba(255,255,255,0.4)';
                    this.loops.forEach((loop, i) => {
                        const area = (loop.length * 0.005).toFixed(1); // Rough area estimation
                        this.ctx.fillText(`Loop ${i+1}: ~${area}m²`, loop[0].x + 20, loop[0].y + 20);
                    });
                }
                
                // Semi-Transparent Loops with Gradient
                this.loops.forEach(circuit => {
                    if (circuit.length < 2) return;
                    for (let i = 0; i < circuit.length - 1; i++) {
                        const ratio = i / circuit.length;
                        const hue = 15 - (ratio * 40); 
                        this.ctx.beginPath();
                        this.ctx.globalAlpha = 0.4; // 40% Transparency
                        this.ctx.strokeStyle = `hsl(${hue < 0 ? 360 + hue : hue}, 100%, 55%)`;
                        this.ctx.lineWidth = 3;
                        this.ctx.moveTo(circuit[i].x, circuit[i].y);
                        this.ctx.lineTo(circuit[i+1].x, circuit[i+1].y);
                        this.ctx.stroke();
                    }
                });
                this.ctx.globalAlpha = 1.0;
                
                // Preview
                if (this.isDrawing) {
                    this.ctx.strokeStyle = 'rgba(76, 194, 255, 0.6)'; this.ctx.setLineDash([5, 5]);
                    if (this.mode === 'room') {
                        const x = Math.min(this.startPoint.x, this.currentPoint.x), y = Math.min(this.startPoint.y, this.currentPoint.y);
                        this.ctx.strokeRect(x,y,Math.abs(this.startPoint.x-this.currentPoint.x), Math.abs(this.startPoint.y-this.currentPoint.y));
                    } else {
                        this.ctx.beginPath(); this.ctx.moveTo(this.startPoint.x, this.startPoint.y); this.ctx.lineTo(this.currentPoint.x, this.currentPoint.y); this.ctx.stroke();
                    }
                    this.ctx.setLineDash([]);
                }
                
                this.ctx.restore();
                this.drawChart();
                this.updateGlobalEfficiency();
            }
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    }

    updateGlobalEfficiency() {
        if (!this.isSimulating) return;
        // Efficiency = 1 - (Heat Loss to Ground / Total Heat Input)
        const lossFactor = (this.insulationFloor < 0.02) ? 0.4 : (0.1 / this.insulationFloor);
        const eff = Math.max(75, Math.min(98, 98 - (lossFactor * 10)));
        document.getElementById('h-efficiency').textContent = `${eff.toFixed(0)}%`;
    }

    drawHeatmap() {
        if (!this.airGrid) return;
        const w = this.simW, h = this.simH;
        const imgData = this.ctx.createImageData(w, h);
        
        for (let i = 0; i < w * h; i++) {
            const t = this.airGrid[i];
            const r = Math.max(0, Math.min(1, (t - 15) / 12));
            // HSL to RGB conversion for heatmap
            const hue = (240 - r * 240) / 360;
            const rgb = this.hslToRgb(hue, 0.8, 0.5);
            
            const idx = i * 4;
            imgData.data[idx] = rgb[0];
            imgData.data[idx+1] = rgb[1];
            imgData.data[idx+2] = rgb[2];
            imgData.data[idx+3] = 130; // 0.5 Alpha
        }
        
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = w;
        tempCanvas.height = h;
        tempCanvas.getContext('2d').putImageData(imgData, 0, 0);
        
        this.ctx.drawImage(tempCanvas, 0, 0, w * this.pxGrid, h * this.pxGrid);
    }

    hslToRgb(h, s, l) {
        let r, g, b;
        if (s == 0) { r = g = b = l; } 
        else {
            const hue2rgb = (p, q, t) => {
                if (t < 0) t += 1;
                if (t > 1) t -= 1;
                if (t < 1/6) return p + (q - p) * 6 * t;
                if (t < 1/2) return q;
                if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
                return p;
            };
            const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
            const p = 2 * l - q;
            r = hue2rgb(p, q, h + 1/3);
            g = hue2rgb(p, q, h);
            b = hue2rgb(p, q, h - 1/3);
        }
        return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
    }
}

// Global Start
const app = new HeatSimulator();
