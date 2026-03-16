import { PhysicsEngine } from './physics.js';
import { Renderer } from './renderer.js';
import { UIController } from './ui.js';
import { distToSegment } from './utils.js';

export class HeatSimulator {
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
        this.stateB = null;
        this.viewMode = '2d';
        this.viewTilt = 0.6;
        this.viewRotation = 0.785; // 45 degrees
        
        this.pxPerMeter = 100;
        this.gridSize = 0.1;
        this.pxGrid = this.pxPerMeter * this.gridSize;
        this.simRes = 25;
        this.simScale = 100 / this.simRes;
        
        this.width = 0;
        this.height = 0;
        this.isSimulating = false;
        this.slabGrid = null;
        this.surfaceGrid = null;
        this.volumetricAirGrid = null; // 3D temperature grid
        this.volVX = null; // 3D velocity X
        this.volVY = null; // 3D velocity Y
        this.volVZ = null; // 3D velocity Z
        this.zLayers = 10; // Vertical resolution
        this.roomMask = null;
        this.wallMask = null;
        this.simOffsetX = 0;
        this.simOffsetY = 0;
        this.perfHistory = [];
        this.smoothedAvg = undefined;
        
        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCtx = this.offscreenCanvas.getContext('2d');
        
        // Modules
        this.physics = new PhysicsEngine(this);
        this.renderer = new Renderer(this);
        this.ui = new UIController(this);

        this.init();
        this.startLoop();
    }

    init() {
        this.resize();
        window.addEventListener('resize', () => this.resize());
        this.canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
        window.addEventListener('mousemove', (e) => this.onMouseMove(e));
        window.addEventListener('mouseup', (e) => this.onMouseUp(e));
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
        
        const mX = (p.x / 100).toFixed(2);
        const mY = (p.y / 100).toFixed(2);
        let airT = "---", surfT = "---";
        if (this.isSimulating && this.volumetricAirGrid && this.surfaceGrid) {
            const gx = Math.round((p.x - this.simOffsetX) / this.simScale);
            const gy = Math.round((p.y - this.simOffsetY) / this.simScale);
            const bIdx = gy * this.simW + gx;
            if (gx >= 0 && gx < this.simW && gy >= 0 && gy < this.simH) {
                // Sample air at 1.2m (Layer 4)
                const vIdx = (4 * this.simW * this.simH) + bIdx;
                airT = this.volumetricAirGrid[vIdx]?.toFixed(1) || "---";
                surfT = this.surfaceGrid[bIdx]?.toFixed(1) || "---";
            }
        }
        document.getElementById('cursor-info').textContent = `Air (1.2m): ${airT}°C | Surface: ${surfT}°C | ${mX}m, ${mY}m`;
        
        if (this.isSimulating && this.airGrid) this.updateProbe(p);
        else {
            const probeSec = document.getElementById('thermal-probe-section');
            if (probeSec) probeSec.style.display = 'none';
        }
    }

    onMouseUp() {
        if (!this.isDrawing) return;
        this.isDrawing = false;
        
        if (this.mode === 'eraser') {
            this.elements = this.elements.filter(el => {
                const d = distToSegment(this.currentPoint, {x: el.x1, y: el.y1}, {x: el.x2, y: el.y2});
                return d > 15;
            });
        } else if (this.mode === 'room') {
            const x1 = Math.min(this.startPoint.x, this.currentPoint.x), x2 = Math.max(this.startPoint.x, this.currentPoint.x);
            const y1 = Math.min(this.startPoint.y, this.currentPoint.y), y2 = Math.max(this.startPoint.y, this.currentPoint.y);
            if (x2-x1 > 5 && y2-y1 > 5) {
                this.elements.push({ type: 'wall', x1, y1, x2, y2: y1 });
                this.elements.push({ type: 'wall', x1: x2, y1, x2, y2 });
                this.elements.push({ type: 'wall', x1: x2, y1: y2, x2: x1, y2 });
                this.elements.push({ type: 'wall', x1, y1: y2, x2: x1, y2: y1 });
            }
        } else if (this.mode === 'furniture') {
            const x1 = Math.min(this.startPoint.x, this.currentPoint.x), x2 = Math.max(this.startPoint.x, this.currentPoint.x);
            const y1 = Math.min(this.startPoint.y, this.currentPoint.y), y2 = Math.max(this.startPoint.y, this.currentPoint.y);
            if (x2-x1 > 5 && y2-y1 > 5) this.elements.push({ type: 'furniture', subType: this.selectedFurnitureType, x1, y1, x2, y2 });
        } else if (this.mode === 'north') {
            const dx = this.currentPoint.x - this.startPoint.x, dy = this.currentPoint.y - this.startPoint.y;
            this.northRotation = Math.atan2(dy, dx) + Math.PI/2;
        } else if (this.mode === 'zone') {
            const x1 = Math.min(this.startPoint.x, this.currentPoint.x), x2 = Math.max(this.startPoint.x, this.currentPoint.x);
            const y1 = Math.min(this.startPoint.y, this.currentPoint.y), y2 = Math.max(this.startPoint.y, this.currentPoint.y);
            if (x2-x1 > 5 && y2-y1 > 5) this.elements.push({ type: 'zone', x1, y1, x2, y2 });
        } else {
            if (Math.abs(this.startPoint.x - this.currentPoint.x) > 5 || Math.abs(this.startPoint.y - this.currentPoint.y) > 5) {
                this.elements.push({ type: this.mode, x1: this.startPoint.x, y1: this.startPoint.y, x2: this.currentPoint.x, y2: this.currentPoint.y });
            }
        }
    }

    initParticles() {
        this.particles = [];
        for (let i = 0; i < 200; i++) {
            this.particles.push({ 
                x: Math.random() * this.width, 
                y: Math.random() * this.height, 
                z: Math.random() * 300, // 0 to 3m
                age: Math.random() * 100,
                vx: 0,
                vy: 0,
                vz: 0
            });
        }
    }

    updateProbe(p) {
        const gx = Math.round((p.x - this.simOffsetX) / this.simScale);
        const gy = Math.round((p.y - this.simOffsetY) / this.simScale);
        const idx = gy * this.simW + gx;
        const probeSec = document.getElementById('thermal-probe-section');
        if (gx >= 0 && gx < this.simW && gy >= 0 && gy < this.simH && this.roomMask[idx]) {
            if (probeSec) probeSec.style.display = 'block';
            const slab = this.slabGrid[idx];
            const surf = this.surfaceGrid[idx];
            const air = this.volumetricAirGrid[(4 * this.simW * this.simH) + idx]; // 1.2m
            const ceiling = this.volumetricAirGrid[((this.zLayers-1) * this.simW * this.simH) + idx]; // 3.0m
            document.getElementById('pb-slab').textContent = `${slab.toFixed(1)}°C`;
            document.getElementById('pb-surf').textContent = `${surf.toFixed(1)}°C`;
            document.getElementById('pb-air').textContent = `${air.toFixed(1)}°C`;
            this.renderer.drawProbeChart(slab, surf, air, ceiling);
        } else {
            if (probeSec) probeSec.style.display = 'none';
        }
    }

    distToSegment(p, v, w) { return distToSegment(p, v, w); }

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
        this.loops = []; let totalLength = 0;
        rooms.forEach((cells) => {
            let minX = w, maxX = 0, minY = h, maxY = 0;
            const rMask = new Uint8Array(w * h);
            cells.forEach(c => { minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y); rMask[c.y * w + c.x] = 1; });
            const pxS = this.simScale; const circuit = [];
            let il = minX, ir = maxX, it = minY, ib = maxY;
            const inward = [];
            while (il <= ir && it <= ib) {
                for (let x = il; x <= ir; x++) if(rMask[it * w + x]) inward.push({x: x * pxS, y: it * pxS});
                for (let y = it + 1; y <= ib; y++) if(rMask[y * w + ir]) inward.push({x: ir * pxS, y: y * pxS});
                if (it < ib) for (let x = ir - 1; x >= il; x--) if(rMask[ib * w + x]) inward.push({x: x * pxS, y: ib * pxS});
                if (it + (sp*2) < ib) for (let y = ib - 1; y >= it + (sp*2); y--) if(rMask[y * w + il]) inward.push({x: il * pxS, y: y * pxS});
                il += sp * 2; ir -= sp * 2; it += sp * 2; ib -= sp * 2;
            }
            const outward = [];
            let ol = minX + sp, or = maxX - sp, ot = minY + sp, ob = maxY - sp;
            while (ol <= or && ot <= ob) {
                for (let x = ol; x <= or; x++) if(rMask[ot * w + x]) outward.push({x: x * pxS, y: ot * pxS});
                for (let y = ot + 1; y <= ob; y++) if(rMask[y * w + or]) outward.push({x: or * pxS, y: y * pxS});
                if (ot < ob) for (let x = or - 1; x >= ol; x--) if(rMask[ob * w + x]) outward.push({x: x * pxS, y: ob * pxS});
                if (ot + (sp*2) < ob) for (let y = ob - 1; y >= ot + (sp*2); y--) if(rMask[y * w + ol]) outward.push({x: ol * pxS, y: y * pxS});
                ol += sp * 2; or -= sp * 2; ot += sp * 2; ob -= sp * 2;
            }
            const fullPath = [];
            const merge = (pts) => {
                pts.forEach(p => {
                    if (fullPath.length > 0) {
                        const last = fullPath[fullPath.length-1];
                        const dx = Math.abs(p.x - last.x), dy = Math.abs(p.y - last.y);
                        if (dx > pxS*1.1 || dy > pxS*1.1) {
                            const steps = Math.max(dx, dy) / pxS;
                            for (let s=1; s<=steps; s++) fullPath.push({ x: last.x + (p.x - last.x) * (s/steps), y: last.y + (p.y - last.y) * (s/steps) });
                        } else fullPath.push(p);
                    } else fullPath.push(p);
                });
            };
            merge(inward); merge(outward.reverse());
            if (fullPath.length > 2) { this.loops.push(fullPath); totalLength += (fullPath.length * (this.simScale/100)); }
        });
        document.getElementById('stat-length').textContent = `${totalLength.toFixed(1)} m`;
    }
    analyzeGeometry() {
        const w = Math.ceil(this.width / this.simScale), h = Math.ceil(this.height / this.simScale);
        if (this.elements.filter(e => e.type === 'wall').length < 3) return [];
        const coll = new Uint8Array(w * h);
        this.elements.filter(el => el.type === 'wall').forEach(el => {
            this.plotLine(Math.round(el.x1/this.simScale), Math.round(el.y1/this.simScale), Math.round(el.x2/this.simScale), Math.round(el.y2/this.simScale), (x,y) => { if (x>=0 && x<w && y>=0 && y<h) coll[y*w+x] = 1; });
        });
        const ext = new Uint8Array(w * h);
        const stack = [[0,0]]; if (coll[0] === 0) ext[0] = 1; 
        while(stack.length > 0) {
            const [cx,cy] = stack.pop();
            [[cx+1,cy],[cx-1,cy],[cx,cy+1],[cx,cy-1]].forEach(([nx,ny]) => { if(nx>=0 && nx<w && ny>=0 && ny<h && !coll[ny*w+nx] && !ext[ny*w+nx]) { ext[ny*w+nx]=1; stack.push([nx,ny]); } });
        }
        const rooms = []; const roomMap = new Int16Array(w * h).fill(-1); let roomCount = 0;
        for (let i = 0; i < w * h; i++) {
            if (coll[i] === 0 && ext[i] === 0 && roomMap[i] === -1) {
                const roomCells = []; const rStack = [[i % w, Math.floor(i / w)]]; roomMap[i] = roomCount;
                while (rStack.length > 0) {
                    const [rx, ry] = rStack.pop(); roomCells.push({x: rx, y: ry});
                    [[rx+1,ry],[rx-1,ry],[rx,ry+1],[rx,ry-1]].forEach(([nx,ny]) => {
                        const nIdx = ny * w + nx; if (nx>=0 && nx<w && ny>=0 && ny<h && coll[nIdx]===0 && ext[nIdx]===0 && roomMap[nIdx]===-1) { roomMap[nIdx] = roomCount; rStack.push([nx, ny]); }
                    });
                }
                if (roomCells.length > (0.4 / (this.simScale/100)**2)) { rooms.push(roomCells); roomCount++; }
            }
        }
        this.rooms = rooms; return rooms;
    }


    calcSimBounds() {
        if (this.elements.length === 0) return { x1: 0, y1: 0, x2: this.width, y2: this.height };
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        this.elements.forEach(el => {
            x1 = Math.min(x1, el.x1, el.x2 || el.x1);
            y1 = Math.min(y1, el.y1, el.y2 || el.y1);
            x2 = Math.max(x2, el.x1, el.x2 || el.x1);
            y2 = Math.max(y2, el.y1, el.y2 || el.y1);
        });
        const margin = 50; 
        return {
            x1: Math.max(0, x1 - margin),
            y1: Math.max(0, y1 - margin),
            x2: Math.min(this.width, x2 + margin),
            y2: Math.min(this.height, y2 + margin)
        };
    }

    toggleSim() {
        this.isSimulating = !this.isSimulating;
        const btn = document.getElementById('btn-run-sim');
        if (btn) btn.textContent = this.isSimulating ? 'Stop Simulation' : 'Run Simulation';
        if (this.isSimulating) {
            const bounds = this.calcSimBounds();
            this.simOffsetX = Math.floor(bounds.x1 / this.simScale) * this.simScale;
            this.simOffsetY = Math.floor(bounds.y1 / this.simScale) * this.simScale;
            this.simW = Math.ceil((bounds.x2 - this.simOffsetX) / this.simScale);
            this.simH = Math.ceil((bounds.y2 - this.simOffsetY) / this.simScale);
            
            const size = this.simW * this.simH;
            const volSize = size * this.zLayers;
            const startT = this.outsideTemp;
            
            this.slabGrid = new Float32Array(size).fill(startT);
            this.surfaceGrid = new Float32Array(size).fill(startT);
            this.volumetricAirGrid = new Float32Array(volSize).fill(startT);
            this.volVX = new Float32Array(volSize).fill(0);
            this.volVY = new Float32Array(volSize).fill(0);
            this.volVZ = new Float32Array(volSize).fill(0);

            this.roomMask = new Uint8Array(size);
            this.wallMask = new Uint8Array(size);
            
            this.analyzeGeometry();
            
            this.rooms.forEach(room => room.forEach(cell => { 
                const gx = cell.x - Math.floor(this.simOffsetX / this.simScale);
                const gy = cell.y - Math.floor(this.simOffsetY / this.simScale);
                if (gx >= 0 && gx < this.simW && gy >= 0 && gy < this.simH) {
                    const bIdx = gy * this.simW + gx;
                    this.roomMask[bIdx] = 1;
                    // Seed room temperature
                    this.slabGrid[bIdx] = startT + 18;
                    this.surfaceGrid[bIdx] = startT + 18;
                    for(let z=0; z<this.zLayers; z++) {
                        this.volumetricAirGrid[z*size + bIdx] = startT + 18;
                    }
                }
            }));

            for (let j = 0; j < this.simH; j++) {
                for (let i = 0; i < this.simW; i++) {
                    const idx = j * this.simW + i;
                    if (this.roomMask[idx] === 1) {
                        const boundary = this.isAtWall(i + Math.floor(this.simOffsetX / this.simScale), j + Math.floor(this.simOffsetY / this.simScale));
                        if (boundary === 'window') this.wallMask[idx] = 2;
                        else if (boundary) this.wallMask[idx] = 1;
                    }
                }
            }
            this.perfHistory = []; this.smoothedAvg = undefined;
        }
    }

    isAtWall(gx, gy) {
        const x = gx * this.simScale, y = gy * this.simScale;
        const threshold = 15; let found = null;
        for (const el of this.elements) {
            const d = distToSegment({x, y}, {x: el.x1, y: el.y1}, {x: el.x2, y: el.y2});
            if (d < threshold) { if (el.type === 'window') return 'window'; found = el.type; }
        }
        return found;
    }

    syncToB() {
        this.stateB = {
            elements: JSON.parse(JSON.stringify(this.elements)),
            loops: JSON.parse(JSON.stringify(this.loops)),
            slabGrid: this.slabGrid ? new Float32Array(this.slabGrid) : null,
            surfaceGrid: this.surfaceGrid ? new Float32Array(this.surfaceGrid) : null,
            volumetricAirGrid: this.volumetricAirGrid ? new Float32Array(this.volumetricAirGrid) : null,
            totalPowerKW: this.totalPowerKW,
            avgTemp: this.smoothedAvg || 0,
            score: 0
        };
        console.log("Synced to B");
    }

    startLoop() {
        const loop = () => {
            if (this.width === 0) this.resize();
            if (this.width > 0) {
                this.physics.updateSim();
                this.renderer.draw();
                this.updateGlobalEfficiency();
            }
            requestAnimationFrame(loop);
        };
        loop();
    }

    updateGlobalEfficiency() {
        if (!this.isSimulating) return;
        const lossFactor = (this.insulationFloor < 0.02) ? 0.4 : (0.1 / this.insulationFloor);
        const eff = Math.max(75, Math.min(98, 98 - (lossFactor * 10)));
        document.getElementById('h-efficiency').textContent = `${eff.toFixed(0)}%`;
        const maxT = Math.max(this.waterTemp + 5, this.radiatorTemp);
        document.getElementById('legend-min').textContent = `${this.outsideTemp.toFixed(0)}°C`;
        document.getElementById('legend-max').textContent = `${maxT.toFixed(0)}°C`;
        document.getElementById('stat-avg-temp').textContent = `${(this.smoothedAvg || 0).toFixed(1)} °C`;
        document.getElementById('h-ambient').textContent = `${(this.smoothedAvg || 0).toFixed(1)}°C`;
        document.getElementById('stat-power').textContent = `${(this.totalPowerKW || 0).toFixed(2)} kW`;
        const monthlyCost = (this.totalPowerKW || 0) * 24 * 30 * this.energyPrice;
        document.getElementById('stat-cost').textContent = `€${monthlyCost.toFixed(2)}`;
        this.perfHistory.push(this.smoothedAvg || 0);
        if (this.perfHistory.length > 250) this.perfHistory.shift();
    }
}
