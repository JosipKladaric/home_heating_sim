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
        this.showLoops = true;
        this.showFlow = false;
        this.particles = [];
        
        // Settings
        this.waterTemp = 45;
        this.outsideTemp = 0;
        this.pipeSpacing = 0.15;
        this.insulationFloor = 0.10;
        this.insulationWall = 0.15;
        this.finishResistance = 0.01;
        this.radiatorTemp = 65;
        this.solarTime = 12;
        this.zones = [];
        this.autoMode = true;
        this.zoneTargetTemp = 21;
        this.energyPrice = 0.35;
        this.totalPowerKW = 0;
        this.cumulativeEnergy = 0;
        this.northRotation = 0;
        this.selectedFurnitureType = 'sofa';
        this.selectedSlabType = 'concrete';
        this.selectedWallType = 'brick';
        this.compareMode = false;
        this.stateB = null; // Holds the parallel world
        this.viewMode = '2d';
        this.viewTilt = 0.6;
        
        this.pxPerMeter = 100;
        this.gridSize = 0.1;
        this.pxGrid = this.pxPerMeter * this.gridSize;
        this.simRes = 25; // Nodes per meter (Higher res: 4cm nodes)
        this.simScale = 100 / this.simRes;
        
        // Measurements
        this.width = 0;
        this.height = 0;
        
        // Thermal Grids
        this.isSimulating = false;
        this.simGrid = null;
        this.airGrid = null;
        this.perfHistory = [];
        
        // Graphics Buffers (Optimization to stop flickering)
        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCtx = this.offscreenCanvas.getContext('2d');
        
        this.init();
        this.startLoop();
    }

    init() {
        this.resize();
        window.addEventListener('resize', () => this.resize());
        
        const setMode = (m) => {
            document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
            const btn = document.getElementById(`tool-${m}`);
            if (btn) btn.classList.add('active');
            
            const furOpts = document.getElementById('furniture-options');
            if (furOpts) furOpts.style.display = (m === 'furniture') ? 'block' : 'none';
            
            const zoneCtrls = document.getElementById('zone-controls');
            if (zoneCtrls) zoneCtrls.style.display = (m === 'zone') ? 'block' : 'none';
            
            this.mode = m;
        };

        document.querySelectorAll('.tool-btn').forEach(btn => {
            if (btn.id.startsWith('tool-')) {
                btn.addEventListener('click', () => setMode(btn.id.replace('tool-', '')));
            }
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
        bind('radiator-temp', 'radiatorTemp', 1);
        bind('outside-temp', 'outsideTemp', 1);
        const st = document.getElementById('solar-time');
        const stVal = document.getElementById('val-solar-time');
        if (st && stVal) {
            st.addEventListener('input', e => {
                this.solarTime = parseFloat(e.target.value);
                const h = Math.floor(this.solarTime);
                const m = (this.solarTime % 1) * 60;
                stVal.textContent = `${h}:${m === 0 ? '00' : '30'}`;
            });
        }
        bind('zone-temp', 'zoneTargetTemp', 1);
        bind('energy-price', 'energyPrice', 1);

        document.getElementById('check-auto-mode')?.addEventListener('change', e => {
            this.autoMode = e.target.checked;
        });
        bind('insulation-floor', 'insulationFloor', 100);
        bind('insulation-wall', 'insulationWall', 100);

        document.getElementById('check-show-loops')?.addEventListener('change', e => {
            this.showLoops = e.target.checked;
        });
        document.getElementById('check-show-flow')?.addEventListener('change', e => {
            this.showFlow = e.target.checked;
            if (this.showFlow) this.initParticles();
        });

        document.getElementById('pipe-spacing')?.addEventListener('change', e => {
            this.pipeSpacing = parseInt(e.target.value) / 100;
        });

        document.getElementById('floor-finish')?.addEventListener('change', e => {
            const map = { tiles: 0.01, wood: 0.1, carpet: 0.15 };
            this.finishResistance = map[e.target.value] || 0.01;
        });

        document.getElementById('furniture-type')?.addEventListener('change', e => {
            this.selectedFurnitureType = e.target.value;
        });

        document.getElementById('slab-type')?.addEventListener('change', e => {
            this.selectedSlabType = e.target.value;
        });

        document.getElementById('wall-type')?.addEventListener('change', e => {
            this.selectedWallType = e.target.value;
        });

        // Botton Actions
        document.getElementById('btn-generate-loops')?.addEventListener('click', () => this.generateLoops());
        document.getElementById('btn-run-sim')?.addEventListener('click', () => this.toggleSim());
        document.getElementById('zoom-in')?.addEventListener('click', () => this.zoom *= 1.25);
        document.getElementById('zoom-out')?.addEventListener('click', () => this.zoom /= 1.25);

        // Benchmarking Bindings
        document.getElementById('check-compare-mode')?.addEventListener('change', e => {
            this.compareMode = e.target.checked;
            document.getElementById('benchmark-tools').style.display = this.compareMode ? 'block' : 'none';
            document.getElementById('score-overlay').style.display = this.compareMode ? 'flex' : 'none';
            if (this.compareMode && !this.stateB) this.syncToB();
        });

        document.getElementById('btn-sync-bench')?.addEventListener('click', () => this.syncToB());

        document.getElementById('view-mode')?.addEventListener('change', e => {
            this.viewMode = e.target.value;
            document.getElementById('tilt-control').style.display = (this.viewMode === '3d') ? 'flex' : 'none';
        });

        document.getElementById('view-tilt')?.addEventListener('input', e => {
            this.viewTilt = parseFloat(e.target.value);
        });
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
        
        // Cursor Update (FDM 3.0: Air vs Surface)
        const mX = (p.x / 100).toFixed(2);
        const mY = (p.y / 100).toFixed(2);
        let airT = "---";
        let surfT = "---";
        if (this.isSimulating && this.airGrid && this.surfaceGrid) {
            const gx = Math.round(p.x / this.simScale);
            const gy = Math.round(p.y / this.simScale);
            const idx = gy * this.simW + gx;
            if (gx >= 0 && gx < this.simW && gy >= 0 && gy < this.simH) {
                airT = this.airGrid[idx].toFixed(1);
                surfT = this.surfaceGrid[idx].toFixed(1);
            }
        }
        document.getElementById('cursor-info').textContent = `Air: ${airT}°C | Surface: ${surfT}°C | ${mX}m, ${mY}m`;
        
        // FDM 4.0: Thermal Probe Update
        if (this.isSimulating && this.airGrid) {
            this.updateProbe(p);
        } else {
            document.getElementById('thermal-probe').style.display = 'none';
        }
    }

    initParticles() {
        this.particles = [];
        for (let i = 0; i < 150; i++) {
            this.particles.push({
                x: Math.random() * this.width,
                y: Math.random() * this.height,
                age: Math.random() * 100
            });
        }
    }

    updateProbe(p) {
        const gx = Math.round(p.x / this.simScale);
        const gy = Math.round(p.y / this.simScale);
        const idx = gy * this.simW + gx;
        const probeEl = document.getElementById('thermal-probe');

        if (gx >= 0 && gx < this.simW && gy >= 0 && gy < this.simH && this.roomMask[idx]) {
            probeEl.style.display = 'flex';
            const slab = this.slabGrid[idx];
            const surf = this.surfaceGrid[idx];
            const air = this.airGrid[idx];
            // Estimate ceiling as slightly warmer or cooler based on air temp vs surface
            const ceiling = air + (air - surf) * 0.2;

            document.getElementById('pb-slab').textContent = `${slab.toFixed(1)}°C`;
            document.getElementById('pb-surf').textContent = `${surf.toFixed(1)}°C`;
            document.getElementById('pb-air').textContent = `${air.toFixed(1)}°C`;

            this.drawProbeChart(slab, surf, air, ceiling);
        } else {
            probeEl.style.display = 'none';
        }
    }

    drawProbeChart(slab, surf, air, ceiling) {
        const canvas = document.getElementById('probe-chart');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const temps = [slab, surf, air, ceiling];
        const min = Math.min(...temps, 15) - 2;
        const max = Math.max(...temps, 25) + 2;
        const getY = (t) => h - ((t - min) / (max - min || 1)) * h;

        // Draw profile line
        ctx.beginPath();
        ctx.strokeStyle = '#4cc2ff';
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        
        // Pts: [0m (Slab), 0.05m (Surf), 1.0m (Air), 2.5m (Ceiling)]
        const pts = [
            { x: 20, y: getY(slab) },
            { x: 40, y: getY(surf) },
            { x: 80, y: getY(air) },
            { x: 110, y: getY(ceiling) }
        ];

        ctx.moveTo(pts[0].x, pts[0].y);
        pts.forEach(p => ctx.lineTo(p.x, p.y));
        ctx.stroke();

        // Dots
        pts.forEach((p, i) => {
            ctx.fillStyle = i === 2 ? '#fff' : '#4cc2ff';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
            ctx.fill();
        });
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
        } else if (this.mode === 'furniture') {
            const x1 = Math.min(this.startPoint.x, this.currentPoint.x);
            const x2 = Math.max(this.startPoint.x, this.currentPoint.x);
            const y1 = Math.min(this.startPoint.y, this.currentPoint.y);
            const y2 = Math.max(this.startPoint.y, this.currentPoint.y);
            if (x2-x1 > 5 && y2-y1 > 5) {
                this.elements.push({ type: 'furniture', subType: this.selectedFurnitureType, x1: x1, y1: y1, x2: x2, y2: y2 });
            }
        } else if (this.mode === 'north') {
            const dx = this.currentPoint.x - this.startPoint.x;
            const dy = this.currentPoint.y - this.startPoint.y;
            this.northRotation = Math.atan2(dy, dx) + Math.PI/2;
        } else if (this.mode === 'zone') {
            const x1 = Math.min(this.startPoint.x, this.currentPoint.x);
            const x2 = Math.max(this.startPoint.x, this.currentPoint.x);
            const y1 = Math.min(this.startPoint.y, this.currentPoint.y);
            const y2 = Math.max(this.startPoint.y, this.currentPoint.y);
            if (x2-x1 > 5 && y2-y1 > 5) {
                this.elements.push({ type: 'zone', x1: x1, y1: y1, x2: x2, y2: y2 });
                document.getElementById('zone-controls').style.display = 'block';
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
        const w = Math.ceil(this.width / this.simScale), h = Math.ceil(this.height / this.simScale);
        const rooms = this.analyzeGeometry();
        if (rooms.length === 0) return;

        const sp = Math.max(1, Math.round(this.pipeSpacing / (this.simScale/100)));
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
            
            const pxS = this.simScale;
            const circuit = [];
            
            // FDM 3.0 Continuous Spiral Pathfinding
            let il = minX, ir = maxX, it = minY, ib = maxY;
            const inward = [];
            while (il <= ir && it <= ib) {
                // Top (L->R)
                for (let x = il; x <= ir; x++) if(rMask[it * w + x]) inward.push({x: x * pxS, y: it * pxS});
                // Right (T->B)
                for (let y = it + 1; y <= ib; y++) if(rMask[y * w + ir]) inward.push({x: ir * pxS, y: y * pxS});
                // Bottom (R->L)
                if (it < ib) {
                    for (let x = ir - 1; x >= il; x--) if(rMask[ib * w + x]) inward.push({x: x * pxS, y: ib * pxS});
                }
                // Left (B->T) - stop early to bridge to next ring
                if (it + (sp*2) < ib) {
                    for (let y = ib - 1; y >= it + (sp*2); y--) if(rMask[y * w + il]) inward.push({x: il * pxS, y: y * pxS});
                }
                il += sp * 2; ir -= sp * 2; it += sp * 2; ib -= sp * 2;
            }

            const outward = [];
            let ol = minX + sp, or = maxX - sp, ot = minY + sp, ob = maxY - sp;
            while (ol <= or && ot <= ob) {
                // Top (L->R)
                for (let x = ol; x <= or; x++) if(rMask[ot * w + x]) outward.push({x: x * pxS, y: ot * pxS});
                // Right (T->B)
                for (let y = ot + 1; y <= ob; y++) if(rMask[y * w + or]) outward.push({x: or * pxS, y: y * pxS});
                // Bottom (R->L)
                if (ot < ob) {
                    for (let x = or - 1; x >= ol; x--) if(rMask[ob * w + x]) outward.push({x: x * pxS, y: ob * pxS});
                }
                // Left (B->T)
                if (ot + (sp*2) < ob) {
                    for (let y = ob - 1; y >= ot + (sp*2); y--) if(rMask[y * w + ol]) outward.push({x: ol * pxS, y: y * pxS});
                }
                ol += sp * 2; or -= sp * 2; ot += sp * 2; ob -= sp * 2;
            }

            // Connection Logic: Bridge the jump between shells
            const fullPath = [];
            const merge = (pts) => {
                pts.forEach(p => {
                    if (fullPath.length > 0) {
                        const last = fullPath[fullPath.length-1];
                        const dx = Math.abs(p.x - last.x), dy = Math.abs(p.y - last.y);
                        // If gap detected, linearly interpolate to keep flow continuous
                        if (dx > pxS*1.1 || dy > pxS*1.1) {
                            const steps = Math.max(dx, dy) / pxS;
                            for (let s=1; s<=steps; s++) {
                                fullPath.push({
                                    x: last.x + (p.x - last.x) * (s/steps),
                                    y: last.y + (p.y - last.y) * (s/steps)
                                });
                            }
                        } else {
                            fullPath.push(p);
                        }
                    } else {
                        fullPath.push(p);
                    }
                });
            };

            merge(inward);
            merge(outward.reverse());
            
            if (fullPath.length > 2) {
                this.loops.push(fullPath);
                totalLength += (fullPath.length * (this.simScale/100));
            }
        });

        this.rooms = rooms; // Store rooms for sim masking
        document.getElementById('stat-length').textContent = `${totalLength.toFixed(1)} m`;
    }

    analyzeGeometry() {
        const w = Math.ceil(this.width / this.simScale), h = Math.ceil(this.height / this.simScale);
        if (this.elements.filter(e => e.type === 'wall').length < 3) return [];
        
        const coll = new Uint8Array(w * h);
        this.elements.filter(el => el.type === 'wall').forEach(el => {
            this.plotLine(Math.round(el.x1/this.simScale), Math.round(el.y1/this.simScale), Math.round(el.x2/this.simScale), Math.round(el.y2/this.simScale), (x,y) => {
                if (x>=0 && x<w && y>=0 && y<h) coll[y*w+x] = 1;
            });
        });

        const ext = new Uint8Array(w * h);
        const stack = [[0,0]]; 
        if (coll[0] === 0) ext[0] = 1; 
        while(stack.length > 0) {
            const [cx,cy] = stack.pop();
            [[cx+1,cy],[cx-1,cy],[cx,cy+1],[cx,cy-1]].forEach(([nx,ny]) => {
                if(nx>=0 && nx<w && ny>=0 && ny<h && !coll[ny*w+nx] && !ext[ny*w+nx]) { 
                    ext[ny*w+nx]=1; stack.push([nx,ny]); 
                }
            });
        }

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
                            roomMap[nIdx] = roomCount; rStack.push([nx, ny]);
                        }
                    });
                }
                if (roomCells.length > (0.4 / (this.simScale/100)**2)) { // sensitivity for radiators
                    rooms.push(roomCells); roomCount++;
                }
            }
        }
        this.rooms = rooms;
        return rooms;
    }

    toggleSim() {
        this.isSimulating = !this.isSimulating;
        const btn = document.getElementById('btn-run-sim');
        if (btn) btn.textContent = this.isSimulating ? 'Stop Simulation' : 'Run Simulation';
        if (this.isSimulating) {
            this.simW = Math.ceil(this.width / this.simScale);
            this.simH = Math.ceil(this.height / this.simScale);
            const size = this.simW * this.simH;
            
            // FDM 3.0: Multi-layer Grids
            this.slabGrid = new Float32Array(size).fill(this.outsideTemp + 18); // Internal Slab (where pipes are)
            this.surfaceGrid = new Float32Array(size).fill(this.outsideTemp + 18); // Floor Surface
            this.airGrid = new Float32Array(size).fill(this.outsideTemp + 18); // Air volume
            
            // Pre-calculate Masks
            this.roomMask = new Uint8Array(size);
            this.wallMask = new Uint8Array(size);
            
            if (this.rooms.length === 0) this.analyzeGeometry();
            
            if (this.rooms) {
                this.rooms.forEach(room => {
                    room.forEach(cell => {
                        const idx = cell.y * this.simW + cell.x;
                        if (idx < size) this.roomMask[idx] = 1;
                    });
                });
            }

            for (let j = 0; j < this.simH; j++) {
                for (let i = 0; i < this.simW; i++) {
                    const idx = j * this.simW + i;
                    if (this.roomMask[idx] === 1) {
                        const boundary = this.isAtWall(i, j);
                        if (boundary === 'window') this.wallMask[idx] = 2;
                        else if (boundary) this.wallMask[idx] = 1;
                    }
                }
            }
            
            this.perfHistory = [];
            this.smoothedAvg = undefined;
        }
    }
    updateSim() {
        if (!this.isSimulating || !this.slabGrid) return;
        const w = this.simW, h = this.simH, totalNodes = w * h;
        
        // FDM 3.0 Sub-stepping for precision (2 steps per frame)
        for(let step = 0; step < 2; step++) {
            const nextSlab = new Float32Array(this.slabGrid);
            const nextSurf = new Float32Array(this.surfaceGrid);
            const nextAir = new Float32Array(this.airGrid);

            const dx = 0.1;
            const dt = 30; // Half-minute steps
            const timeScale = 40; 
            
            const epsilon = 0.9; // Emissivity
            const sigma = 5.67e-8; // Stefan-Boltzmann
            const subDT = dt * timeScale;

            // FDM 4.0: Material Property Tables
            const slabProps = {
                concrete: { k: 1.8, C: 3200 },
                anhydrite: { k: 2.5, C: 2400 },
                timber: { k: 0.15, C: 800 }
            }[this.selectedSlabType || 'concrete'];

            const wallProps = {
                brick: 0.18,
                stud: 0.22,
                stone: 1.5
            }[this.selectedWallType || 'brick'];

            const k_slab = slabProps.k;
            const C_slab_node = slabProps.C;
            const C_air_node = 150.0;

            for (let j = 0; j < h; j++) {
                for (let i = 0; i < w; i++) {
                     const idx = j * w + i;
                     if (this.roomMask[idx] === 0) {
                        // Independent Radiator Coupling: Ignore room mask if near a hot source
                        let nearRad = false;
                        const rads = this.elements.filter(e => e.type === 'radiator');
                        for(let k=0; k<rads.length; k++) {
                            const el = rads[k];
                            const d = this.distToSegment({x: i * this.simScale, y: j * this.simScale}, {x: el.x1, y: el.y1}, {x: el.x2, y: el.y2});
                            if (d < 15) { nearRad = true; break; }
                        }
                        if (!nearRad) {
                            nextSlab[idx] = this.outsideTemp;
                            nextSurf[idx] = this.outsideTemp;
                            nextAir[idx] = this.outsideTemp;
                            continue;
                        }
                     }

                    // 1. Slab Update (Heavy Thermal Mass)
                    let laplacian = 0;
                    if (i > 0 && i < w - 1 && j > 0 && j < h - 1) {
                        laplacian = (this.slabGrid[idx - 1] + this.slabGrid[idx + 1] + this.slabGrid[idx - w] + this.slabGrid[idx + w] - 4 * this.slabGrid[idx]);
                    }
                    const Q_diff = (k_slab * 0.01 * laplacian);
                    const R_finish = this.finishResistance + 0.04; 
                    const Q_to_surf = (1 / R_finish) * 0.01 * (this.slabGrid[idx] - this.surfaceGrid[idx]);
                    const R_insul = (this.insulationFloor / 0.035) + 0.5;
                    const Q_loss_ground = (1 / R_insul) * 0.01 * (this.slabGrid[idx] - this.outsideTemp);

                    nextSlab[idx] = this.slabGrid[idx] + (subDT * (Q_diff - Q_to_surf - Q_loss_ground)) / C_slab_node;

                    // 2. Surface Update (Exponential Stability)
                    const dT_surf_air = this.surfaceGrid[idx] - this.airGrid[idx];
                    const h_cv = 2.2 * Math.pow(Math.abs(dT_surf_air) + 0.1, 0.25);
                    const T_avg_k = (this.surfaceGrid[idx] + this.airGrid[idx] + 546) / 2;
                    const h_rad = 4 * epsilon * sigma * Math.pow(T_avg_k, 3);
                    const U_total_surf = (h_cv + h_rad) * 0.01;
                    const C_surf_node = C_slab_node * 0.15;
                    
                    // Analytical approach: T = T_target + (T0 - T_target) * exp(-UA/C * dt)
                    const alphaSurf = 1 - Math.exp(-(U_total_surf / C_surf_node) * subDT);
                    nextSurf[idx] = this.surfaceGrid[idx] + (this.slabGrid[idx] - this.surfaceGrid[idx]) * 0.1 + (this.airGrid[idx] - this.surfaceGrid[idx]) * alphaSurf;

                    // 3. Comfort Layer (1m Height) Update
                    // This layer is decoupled from the floor by 1m of air stratification
                    let G_loss_ext = 0;
                    const wallType = this.wallMask[idx];
                    if (wallType > 0) {
                        const U = (wallType === 2) ? 3.5 : wallProps;
                        // Loss to exterior walls at 1m height
                        G_loss_ext = U * (dx * 2.5) * 0.1 * (this.simScale / 10);
                    }

                    const alphaAirLoss = 1 - Math.exp(-(G_loss_ext / C_air_node) * subDT);
                    
                    // Vertical Coupling to Floor (Reduced significantly for 1m height)
                    // At 1m, convection and radiation are the only links to the floor surface
                    const alphaAirGain = 1 - Math.exp(-(U_total_surf / C_air_node) * subDT * 0.08); 
                    
                    nextAir[idx] = this.airGrid[idx] + 
                                  (this.outsideTemp - this.airGrid[idx]) * alphaAirLoss + 
                                  (this.surfaceGrid[idx] - this.airGrid[idx]) * alphaAirGain;
                }
            }

            // 4. Solar Gain & Furniture Physics (Radiant/Obstacle Pass)
            const solarAngle = (this.solarTime - 12) * (Math.PI / 8); // Simple sun arc
            const solarFlux = Math.max(0, Math.cos(solarAngle) * 450); // W/m2 base flux
            
            // FDM 4.0: North orientation offset
            const sX = Math.sin(solarAngle), sY = 0.8;
            const sunDir = { 
                x: sX * Math.cos(this.northRotation) - sY * Math.sin(this.northRotation),
                y: sX * Math.sin(this.northRotation) + sY * Math.cos(this.northRotation)
            };

            this.elements.filter(el => el.type === 'window').forEach(win => {
                const dxW = win.x2 - win.x1, dyW = win.y2 - win.y1;
                const winLen = Math.sqrt(dxW*dxW + dyW*dyW);
                // Simple ray-patch for performance
                for(let k=0; k<=winLen; k+=this.simScale) {
                    const wx = win.x1 + (dxW/winLen)*k;
                    const wy = win.y1 + (dyW/winLen)*k;
                    
                    for(let depth=0; depth<150; depth+=this.simScale) {
                        const sx = wx + sunDir.x * depth;
                        const sy = wy + sunDir.y * depth;
                        const sgx = Math.floor(sx/this.simScale), sgy = Math.floor(sy/this.simScale);
                        if(sgx>=0 && sgx<w && sgy>=0 && sgy<h) {
                            const sIdx = sgy*w + sgx;
                            if(this.roomMask[sIdx]) {
                                // Add 2-5 degrees per step where sun hits
                                nextSurf[sIdx] += (solarFlux * 0.0001); 
                            }
                            // Shadowed by internal walls
                            if(this.wallMask[sIdx] === 1) break; 
                        } else break;
                    }
                }
            });

            // 5. Furniture Thermal Shadows & Obstacles
            this.elements.filter(el => el.type === 'furniture').forEach(fur => {
                const fgx1 = Math.floor(fur.x1/this.simScale), fgx2 = Math.floor(fur.x2/this.simScale);
                const fgy1 = Math.floor(fur.y1/this.simScale), fgy2 = Math.floor(fur.y2/this.simScale);
                for(let fy=fgy1; fy<=fgy2; fy++) {
                    for(let fx=fgx1; fx<=fgx2; fx++) {
                        const fIdx = fy*w + fx;
                        if(fIdx >=0 && fIdx < totalNodes) {
                            // Furniture acts as 5cm insulation layer
                            const insul = fur.subType === 'rug' ? 0.85 : 0.7;
                            nextSurf[fIdx] = nextSurf[fIdx] * insul + (this.slabGrid[fIdx] + (nextAir[fIdx]-nextSurf[fIdx])*0.05)*(1-insul);
                            
                            // Sofas block vertical transfer significantly
                            if (fur.subType !== 'rug') {
                                nextAir[fIdx] = nextAir[fIdx] * 0.98 + this.outsideTemp * 0.02; 
                            }
                        }
                    }
                }
            });

            // 4. Air Mixing Pass (Convective Circulation)
            // Increased to 3 passes for global room distribution
            for (let pass = 0; pass < 3; pass++) {
                const tempAir = new Float32Array(nextAir);
                for (let j = 1; j < h - 1; j++) {
                    for (let i = 1; i < w - 1; i++) {
                        const idx = j * w + i;
                        if(this.roomMask[idx] === 0) {
                            // Also mix air near radiators to ensure propagation
                            let nearRad = false;
                            for(const el of this.elements.filter(e=>e.type==='radiator')) {
                                const d = this.distToSegment({x: i * this.simScale, y: j * this.simScale}, {x: el.x1, y: el.y1}, {x: el.x2, y: el.y2});
                                if (d < 25) { nearRad = true; break; }
                            }
                            if (!nearRad) continue;
                        }
                        
                        // Furniture Obstacle: Reduce mixing speed inside furniture
                        let mixCoeff = 0.24;
                        for(const fur of this.elements.filter(e=>e.type==='furniture')) {
                            if(i*this.simScale >= fur.x1 && i*this.simScale <= fur.x2 && j*this.simScale >= fur.y1 && j*this.simScale <= fur.y2) {
                                mixCoeff = fur.subType === 'rug' ? 0.18 : 0.05; 
                                break;
                            }
                        }
                        
                        const lap = (tempAir[idx - 1] + tempAir[idx + 1] + tempAir[idx - w] + tempAir[idx + w] - 4 * tempAir[idx]);
                        nextAir[idx] += lap * mixCoeff; 
                    }
                }
            }

            // 4. Radiator Heating (High-Performance Dedicated Pass)
            this.elements.filter(el => el.type === 'radiator').forEach(el => {
                const subDT = dt * timeScale;
                const coreSize = 10; // 10cm physical core
                
                const minGX = Math.floor((Math.min(el.x1, el.x2) - coreSize) / this.simScale);
                const maxGX = Math.ceil((Math.max(el.x1, el.x2) + coreSize) / this.simScale);
                const minGY = Math.floor((Math.min(el.y1, el.y2) - coreSize) / this.simScale);
                const maxGY = Math.ceil((Math.max(el.y1, el.y2) + coreSize) / this.simScale);

                for (let gy = Math.max(0, minGY); gy < Math.min(h, maxGY); gy++) {
                    for (let gx = Math.max(0, minGX); gx < Math.min(w, maxGX); gx++) {
                        const idx = gy * w + gx;
                        const d = this.distToSegment({x: gx * this.simScale, y: gy * this.simScale}, {x: el.x1, y: el.y1}, {x: el.x2, y: el.y2});
                        if (d < coreSize) {
                            // Radiator acts as a thermal boundary: directly coupling the air to high temp
                            const coupling = 0.8; // High coupling to air
                            nextAir[idx] = nextAir[idx] * (1 - coupling) + this.radiatorTemp * coupling;
                        }
                    }
                }
            });

            // 8. Pipe Circuits (Heat into Slab)
            let totalPipePower = 0;
            this.loops.forEach(points => {
                let waterT = this.waterTemp;
                const U_pipe_int = 1 / (0.02 / k_slab); // High coupling inside slab
                points.forEach(p => {
                    const gx = Math.round(p.x / this.simScale), gy = Math.round(p.y / this.simScale);
                    if (gx >= 0 && gx < w && gy >= 0 && gy < h) {
                        const idx = gy * w + gx;
                        const pipeArea = 0.006 * (this.simScale / 10); // Adjust pipe area based on simScale
                        const Q = U_pipe_int * pipeArea * (waterT - nextSlab[idx]) * dt * timeScale;
                        nextSlab[idx] += Q / C_slab_node;
                        waterT -= Q / (83.6 * 2000); 
                        if (Q > 0) totalPipePower += Q / subDT;
                    }
                });
            });

            this.slabGrid = nextSlab;
            this.surfaceGrid = nextSurf;
            this.airGrid = nextAir;
            
            // Global Stats & Node Counting (inside loop to support scoring)
            let s = 0, count = 0;
            for (let i = 0; i < totalNodes; i++) {
                if (this.roomMask[i] === 1) {
                    s += this.airGrid[i]; count++;
                }
            }

            // FDM 4.0 Load Tracking
            if (step === 1) {
                this.totalPowerKW = (totalPipePower) / 1000;
                this.cumulativeEnergy += (this.totalPowerKW * (30/3600)); // Still using dt=30
                this.updateBoilerModulation();
                
                if (this.compareMode && this.stateB && this.stateB.slabGrid) {
                    this.updateSimForState(this.stateB);
                }

                // Global Stats & Scoring
                const scoreA = this.calculateDesignScore(this.airGrid, this.totalPowerKW, count);
                let scoreUI = `${scoreA}%`;
                
                if (this.compareMode && this.stateB) {
                    const scoreB = this.stateB.score || 0;
                    scoreUI = `A: ${scoreA}% vs B: ${scoreB}%`;
                }
                
                document.getElementById('stat-score').textContent = scoreUI;
                
                // Final Averaging for next frame
                const rawAvg = count > 0 ? s / count : this.outsideTemp;
                if (this.smoothedAvg === undefined) this.smoothedAvg = rawAvg;
                this.smoothedAvg = this.smoothedAvg * 0.9 + rawAvg * 0.1;
            }
        } // End of sub-stepping loop

        const avg = this.smoothedAvg || this.outsideTemp;
        document.getElementById('stat-avg-temp').textContent = `${avg.toFixed(1)} °C`;
        document.getElementById('h-ambient').textContent = `${avg.toFixed(1)}°C`;
        this.perfHistory.push(avg);
        if (this.perfHistory.length > 250) this.perfHistory.shift();

        document.getElementById('stat-power').textContent = `${(this.totalPowerKW || 0).toFixed(2)} kW`;
        const monthlyCost = (this.totalPowerKW || 0) * 24 * 30 * this.energyPrice;
        document.getElementById('stat-cost').textContent = `€${monthlyCost.toFixed(2)}`;
    }

    updateBoilerModulation() {
        if (!this.autoMode) return;
        
        // Find average temp in zones
        let zoneAvg = 0, count = 0;
        const zones = this.elements.filter(e => e.type === 'zone');
        if (zones.length === 0) return;

        zones.forEach(z => {
            const gx1 = Math.floor(z.x1/this.simScale), gx2 = Math.floor(z.x2/this.simScale);
            const gy1 = Math.floor(z.y1/this.simScale), gy2 = Math.floor(z.y2/this.simScale);
            for(let j=gy1; j<=gy2; j++) {
                for(let i=gx1; i<=gx2; i++) {
                    const idx = j*this.simW + i;
                    if(this.roomMask[idx]) { zoneAvg += this.airGrid[idx]; count++; }
                }
            }
        });

        if (count > 0) {
            const currentTemp = zoneAvg / count;
            const error = this.zoneTargetTemp - currentTemp;
            
            // Simple Proportional Control for water temp
            // If cold, bump water towards 55C. If hot, lower to 25C.
            const targetWater = Math.max(25, Math.min(60, 35 + error * 15));
            this.waterTemp = this.waterTemp * 0.99 + targetWater * 0.01;
            
            // Sync UI
            document.getElementById('water-temp').value = this.waterTemp;
            document.getElementById('val-water-temp').textContent = Math.round(this.waterTemp);
        }
    }

    isAtWall(gx, gy) {
        const x = gx * this.simScale, y = gy * this.simScale;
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
                this.updateSim();
                this.draw();
            }
            requestAnimationFrame(loop);
        };
        loop();
    }

    draw() {
        this.ctx.clearRect(0,0,this.width, this.height);
        
        if (this.compareMode && this.stateB) {
            const halfW = this.width / 2;
            
            // Side A
            this.ctx.save();
            this.ctx.beginPath(); this.ctx.rect(0, 0, halfW, this.height); this.ctx.clip();
            this.drawSimulation(this.ctx, this.elements, this.airGrid, 0);
            this.ctx.restore();
            
            // Side B
            this.ctx.save();
            this.ctx.translate(halfW, 0);
            this.ctx.beginPath(); this.ctx.rect(0, 0, halfW, this.height); this.ctx.clip();
            this.drawSimulation(this.ctx, this.stateB.elements, this.stateB.airGrid, halfW);
            this.ctx.restore();
            
            // Divider
            this.ctx.strokeStyle = 'rgba(255,255,255,0.3)';
            this.ctx.setLineDash([10, 5]);
            this.ctx.beginPath(); this.ctx.moveTo(halfW, 0); this.ctx.lineTo(halfW, this.height); this.ctx.stroke();
            this.ctx.setLineDash([]);
        } else {
            this.drawSimulation(this.ctx, this.elements, this.airGrid, 0);
        }
        
        this.drawChart();
    }

    drawSimulation(ctx, elements, grid, xOffset) {
        if (this.viewMode === '3d') {
            this.draw3DSimulation(ctx, elements, grid);
            return;
        }
        ctx.save();
        ctx.scale(this.zoom, this.zoom);
        
        // Grid
        ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
        const zw = this.width / this.zoom, zh = this.height / this.zoom;
        for (let x=0; x<zw; x+=this.pxGrid) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,zh); ctx.stroke(); }
        for (let y=0; y<zh; y+=this.pxGrid) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(zw,y); ctx.stroke(); }
        
        if (this.isSimulating) {
            this.drawHeatmapOnCtx(ctx, grid);
            if (this.showFlow && grid === this.airGrid) this.drawAirFlowOnCtx(ctx);
        }
        
        this.renderElementsOnCtx(ctx, elements);
        ctx.restore();
    }

    updateGlobalEfficiency() {
        if (!this.isSimulating) return;
        // Efficiency = 1 - (Heat Loss to Ground / Total Heat Input)
        const lossFactor = (this.insulationFloor < 0.02) ? 0.4 : (0.1 / this.insulationFloor);
        const eff = Math.max(75, Math.min(98, 98 - (lossFactor * 10)));
        document.getElementById('h-efficiency').textContent = `${eff.toFixed(0)}%`;
        
        // Update Legend (Once per frame)
        const maxT = Math.max(this.waterTemp + 5, this.radiatorTemp);
        document.getElementById('legend-min').textContent = `${this.outsideTemp.toFixed(0)}°C`;
        document.getElementById('legend-max').textContent = `${maxT.toFixed(0)}°C`;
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
                ctx.fillText(`ZONE: ${this.zoneTargetTemp}°C`, el.x1 + 5, el.y1 + 12);
            }
            ctx.restore();
        });

        // Special Overlays (Loops & Labels)
        if (this.showLoops) {
            // Room Labels logic simplified for Benchmarking
            elements.filter(e => e.type === 'zone').forEach(z => {
                 // ctx.fillText(...)
            });
            this.drawLoopsOnCtx(ctx, this.loops);
        }
        
        // North Arrow
        if (this.mode === 'north' && ctx === this.ctx) {
             // Only draw north arrow on primary context if in that mode
        }
    }

    updateSimForState(state) {
        if (!state || !state.slabGrid) return;
        const w = this.simW, h = this.simH, totalNodes = w * h;
        const dt = 30, timeScale = 40, subDT = dt * timeScale;
        
        // Simplified Physics for Design B (same as updateSim but on state object)
        const nextSlab = new Float32Array(state.slabGrid);
        const nextSurf = new Float32Array(state.surfaceGrid);
        const nextAir = new Float32Array(state.airGrid);

        // Perform 1 pass for B (performance optimization)
        // Note: In a production version, we might do more passes, 
        // but for live benchmarking, 1 pass is usually enough to see trends.
        
        // 1. Air mixing for State B
        const tempAir = new Float32Array(nextAir);
        for (let j = 1; j < h - 1; j++) {
            for (let i = 1; i < w - 1; i++) {
                const idx = j * w + i;
                if (this.roomMask[idx]) {
                    const mix = (tempAir[idx - 1] + tempAir[idx + 1] + tempAir[idx - w] + tempAir[idx + w]) / 4;
                    nextAir[idx] = nextAir[idx] * 0.95 + mix * 0.05;
                }
            }
        }

        // 2. Heat injection for State B
        let statePower = 0;
        state.loops.forEach(points => {
            let waterT = this.waterTemp;
            points.forEach(p => {
                const gx = Math.round(p.x / this.simScale), gy = Math.round(p.y / this.simScale);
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
        state.airGrid = nextAir;
        state.totalPowerKW = statePower / 1000;
        
        // Update Score for B
        let count = 0;
        for(let i=0; i<totalNodes; i++) if(this.roomMask[i]) count++;
        state.score = this.calculateDesignScore(state.airGrid, state.totalPowerKW, count);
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

    drawHeatmapOnCtx(ctx, grid) {
        if (!grid) return;
        const w = this.simW, h = this.simH;
        const imgData = ctx.createImageData(w, h);
        
        const minT = this.outsideTemp;
        const maxT = Math.max(this.waterTemp + 5, this.radiatorTemp);
        const range = Math.max(1, maxT - minT);

        for (let i = 0; i < w * h; i++) {
            const t = grid[i];
            const r = Math.max(0, Math.min(1, (t - minT) / range));
            
            let rgb;
            if (r < 0.8) {
                const hue = (240 - r * 1.1 * 240) / 360;
                rgb = this.hslToRgb(hue, 0.8, 0.5);
            } else {
                const intensity = (r - 0.8) / 0.2;
                rgb = [255, Math.floor(200 * intensity), Math.floor(150 * intensity)];
            }
            
            const idx = i * 4;
            imgData.data[idx] = rgb[0];
            imgData.data[idx+1] = rgb[1];
            imgData.data[idx+2] = rgb[2];
            imgData.data[idx+3] = 130;
        }
        
        if (this.offscreenCanvas.width !== w || this.offscreenCanvas.height !== h) {
            this.offscreenCanvas.width = w;
            this.offscreenCanvas.height = h;
        }
        this.offscreenCtx.putImageData(imgData, 0, 0);
        
        ctx.save();
        ctx.filter = 'blur(4px)';
        ctx.globalAlpha = 0.7;
        ctx.drawImage(this.offscreenCanvas, 0, 0, w * this.simScale, h * this.simScale);
        ctx.restore();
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

    drawAirFlowOnCtx(ctx) {
        if (!this.airGrid || this.particles.length === 0) return;
        const w = this.simW, h = this.simH;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 1;
        ctx.lineCap = 'round';

        this.particles.forEach(p => {
            const gx = Math.floor(p.x / this.simScale);
            const gy = Math.floor(p.y / this.simScale);
            const idx = gy * w + gx;

            if (gx > 0 && gx < w - 1 && gy > 0 && gy < h - 1 && this.roomMask[idx]) {
                const dx = (this.airGrid[idx + 1] - this.airGrid[idx - 1]);
                const dy = (this.airGrid[idx + w] - this.airGrid[idx - w]);
                
                const speed = 0.5;
                p.vx = dx * speed;
                p.vy = dy * speed;
                p.x += p.vx;
                p.y += p.vy;

                ctx.beginPath();
                ctx.moveTo(p.x, p.y);
                ctx.lineTo(p.x - p.vx * 4, p.y - p.vy * 4);
                ctx.stroke();
            }

            p.age++;
            if (p.x < 0 || p.x > this.width || p.y < 0 || p.y > this.height || p.age > 100 || !this.roomMask[idx]) {
                p.x = Math.random() * this.width;
                p.y = Math.random() * this.height;
                p.age = 0;
            }
        });
        ctx.restore();
    }

    syncToB() {
        this.stateB = {
            elements: JSON.parse(JSON.stringify(this.elements)),
            loops: JSON.parse(JSON.stringify(this.loops)),
            slabGrid: this.slabGrid ? new Float32Array(this.slabGrid) : null,
            surfaceGrid: this.surfaceGrid ? new Float32Array(this.surfaceGrid) : null,
            airGrid: this.airGrid ? new Float32Array(this.airGrid) : null,
            totalPowerKW: this.totalPowerKW,
            avgTemp: this.smoothedAvg || 0,
            score: 0
        };
        console.log("Synced to B");
    }

    calculateDesignScore(grid, power, count) {
        if (!grid || count === 0) return 0;
        let sum = 0, sumSq = 0;
        for (let i = 0; i < grid.length; i++) {
            if (this.roomMask[i]) {
                sum += grid[i];
                sumSq += grid[i] * grid[i];
            }
        }
        const mean = sum / count;
        const variance = (sumSq / count) - (mean * mean);
        const stdev = Math.sqrt(variance);

        // Score: Higher is better. 
        // 1. Comfort (0-60 pts): Based on low stdev (evenness)
        const comfort = Math.max(0, 60 - (stdev * 15));
        // 2. Efficiency (0-40 pts): Based on power per m2
        const efficiency = Math.max(0, 40 - (power * 50 / (count * 0.01))); 
        
        return Math.min(100, Math.round(comfort + efficiency));
    }

    project3D(x, y, z) {
        // High-Quality Isometric Projection
        const cx = this.width / 2, cy = this.height / 2;
        const rx = (x - cx) * 0.8;
        const ry = (y - cy) * 0.8;
        
        const px = (rx - ry) * Math.cos(Math.PI / 6);
        const py = (rx + ry) * Math.sin(Math.PI / 6) * this.viewTilt - (z * 0.5);
        
        return { x: px + cx, y: py + cy * 0.8 };
    }

    draw3DSimulation(ctx, elements, grid) {
        ctx.save();
        
        // 1. Draw 3D Base/Slab & Heat Volume (Heat Cloud)
        const w = this.simW, h = this.simH;
        if (this.isSimulating && grid) {
            // Render 3 Slices: Floor, 0.5m, 1.5m
            [0, 20, 60].forEach((z, idx) => {
                this.draw3DHeatmapSlice(ctx, grid, z, idx);
            });
        } else {
            // Draw floor grid in 3D
            ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
            const step = 40;
            for(let x=0; x<this.width; x+=step) {
                const p1 = this.project3D(x, 0, 0), p2 = this.project3D(x, this.height, 0);
                ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
            }
            for(let y=0; y<this.height; y+=step) {
                const p1 = this.project3D(0, y, 0), p2 = this.project3D(this.width, y, 0);
                ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
            }
        }

        // 2. Draw 3D Elements (Extruded Buildings)
        elements.forEach(el => {
            const p1_0 = this.project3D(el.x1, el.y1, 0);
            const p2_0 = this.project3D(el.x2, el.y2, 0);
            const height = (el.type === 'window' || el.type === 'door') ? 80 : 120;
            const p1_h = this.project3D(el.x1, el.y1, height);
            const p2_h = this.project3D(el.x2, el.y2, height);

            ctx.beginPath();
            if (el.type === 'wall' || el.type === 'window') {
                ctx.strokeStyle = el.type === 'window' ? 'rgba(76, 194, 255, 0.6)' : 'rgba(255,255,255,0.3)';
                ctx.lineWidth = 1.5;
                // Vertical lines
                ctx.moveTo(p1_0.x, p1_0.y); ctx.lineTo(p1_h.x, p1_h.y);
                ctx.moveTo(p2_0.x, p2_0.y); ctx.lineTo(p2_h.x, p2_h.y);
                // Top line
                ctx.moveTo(p1_h.x, p1_h.y); ctx.lineTo(p2_h.x, p2_h.y);
                // Glass hatch for windows
                if (el.type === 'window') {
                    ctx.globalAlpha = 0.1;
                    ctx.fillStyle = '#4cc2ff';
                    ctx.beginPath(); ctx.moveTo(p1_0.x, p1_0.y); ctx.lineTo(p1_h.x, p1_h.y); ctx.lineTo(p2_h.x, p2_h.y); ctx.lineTo(p2_0.x, p2_0.y); ctx.fill();
                    ctx.globalAlpha = 1.0;
                }
                ctx.stroke();
            } else if (el.type === 'radiator') {
                 ctx.strokeStyle = '#ff3c00'; ctx.lineWidth = 2;
                 ctx.beginPath(); ctx.moveTo(p1_0.x, p1_0.y); ctx.lineTo(p1_h.x, p1_h.y); ctx.stroke();
            }
        });

        // 3. 3D Air Flow Spirals
        if (this.showFlow) {
            this.particles.forEach(p => {
                const z = (Math.sin(Date.now()*0.002 + p.x*0.01 + p.y*0.01) + 1) * 35; 
                const p3d = this.project3D(p.x, p.y, z);
                ctx.fillStyle = 'rgba(255,255,255,0.7)';
                ctx.beginPath(); ctx.arc(p3d.x, p3d.y, 1.2, 0, Math.PI*2); ctx.fill();
            });
        }

        ctx.restore();
    }

    draw3DHeatmapSlice(ctx, grid, zHeight, sliceIdx) {
        const step = 6; 
        const nodeW = 12, nodeH = 12;
        for (let j = 0; j < this.simH; j += step) {
            for (let i = 0; i < this.simW; i += step) {
                const idx = j * this.simW + i;
                if (!this.roomMask[idx]) continue;
                
                const t = grid[idx];
                const p3d = this.project3D(i * this.simScale, j * this.simScale, zHeight);
                
                const r = Math.max(0, Math.min(1, (t - this.outsideTemp) / 35));
                const alpha = 0.15 - (sliceIdx * 0.04);
                ctx.fillStyle = `hsla(${240 - r * 240}, 100%, 50%, ${alpha})`;
                ctx.fillRect(p3d.x - nodeW/2, p3d.y - nodeH/2, nodeW, nodeH);
            }
        }
    }
}

// Global Start
const app = new HeatSimulator();
