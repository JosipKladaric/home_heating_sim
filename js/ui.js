export class UIController {
    constructor(simulator) {
        this.sim = simulator;
        this.init();
    }

    init() {
        const setMode = (m) => {
            document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
            const btn = document.getElementById(`tool-${m}`);
            if (btn) btn.classList.add('active');
            
            const furOpts = document.getElementById('furniture-options');
            if (furOpts) furOpts.style.display = (m === 'furniture') ? 'block' : 'none';
            
            const zoneCtrls = document.getElementById('zone-controls');
            if (zoneCtrls) zoneCtrls.style.display = (m === 'zone') ? 'block' : 'none';
            
            this.sim.mode = m;
        };

        document.querySelectorAll('.tool-btn').forEach(btn => {
            if (btn.id.startsWith('tool-')) {
                btn.addEventListener('click', () => setMode(btn.id.replace('tool-', '')));
            }
        });

        const bind = (id, prop, scale = 1) => {
            const el = document.getElementById(id);
            const val = document.getElementById(`val-${id}`);
            if (!el) return;
            el.addEventListener('input', e => {
                this.sim[prop] = parseFloat(e.target.value) / scale;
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
                this.sim.solarTime = parseFloat(e.target.value);
                const h = Math.floor(this.sim.solarTime);
                const m = (this.sim.solarTime % 1) * 60;
                stVal.textContent = `${h}:${m === 0 ? '00' : '30'}`;
            });
        }
        
        bind('zone-temp', 'zoneTargetTemp', 1);
        bind('energy-price', 'energyPrice', 1);
        bind('insulation-floor', 'insulationFloor', 100);
        bind('insulation-wall', 'insulationWall', 100);

        document.getElementById('check-auto-mode')?.addEventListener('change', e => {
            this.sim.autoMode = e.target.checked;
        });

        document.getElementById('check-show-loops')?.addEventListener('change', e => {
            this.sim.showLoops = e.target.checked;
        });

        document.getElementById('check-show-flow')?.addEventListener('change', e => {
            this.sim.showFlow = e.target.checked;
            if (this.sim.showFlow) this.sim.initParticles();
        });

        document.getElementById('pipe-spacing')?.addEventListener('change', e => {
            this.sim.pipeSpacing = parseInt(e.target.value) / 100;
        });

        document.getElementById('floor-finish')?.addEventListener('change', e => {
            const map = { tiles: 0.01, wood: 0.1, carpet: 0.15 };
            this.sim.finishResistance = map[e.target.value] || 0.01;
        });

        document.getElementById('furniture-type')?.addEventListener('change', e => {
            this.sim.selectedFurnitureType = e.target.value;
        });

        document.getElementById('slab-type')?.addEventListener('change', e => {
            this.sim.selectedSlabType = e.target.value;
        });

        document.getElementById('wall-type')?.addEventListener('change', e => {
            this.sim.selectedWallType = e.target.value;
        });

        document.getElementById('btn-generate-loops')?.addEventListener('click', () => this.sim.generateLoops());
        document.getElementById('btn-run-sim')?.addEventListener('click', () => this.sim.toggleSim());
        document.getElementById('zoom-in')?.addEventListener('click', () => this.sim.zoom *= 1.25);
        document.getElementById('zoom-out')?.addEventListener('click', () => this.sim.zoom /= 1.25);

        document.getElementById('check-compare-mode')?.addEventListener('change', e => {
            this.sim.compareMode = e.target.checked;
            const benchTools = document.getElementById('benchmark-tools');
            if (benchTools) benchTools.style.display = this.sim.compareMode ? 'block' : 'none';
            if (this.sim.compareMode && !this.sim.stateB) this.sim.syncToB();
        });

        document.getElementById('btn-sync-bench')?.addEventListener('click', () => this.sim.syncToB());

        document.getElementById('view-mode')?.addEventListener('change', e => {
            this.sim.viewMode = e.target.value;
            document.getElementById('tilt-control').style.display = (this.sim.viewMode === '3d') ? 'flex' : 'none';
        });

        document.getElementById('view-tilt')?.addEventListener('input', e => {
            this.sim.viewTilt = parseFloat(e.target.value);
        });

        document.getElementById('view-rotation')?.addEventListener('input', e => {
            this.sim.viewRotation = parseFloat(e.target.value);
        });

        document.getElementById('btn-reset')?.addEventListener('click', () => { 
            this.sim.elements = []; this.sim.loops = []; this.sim.isSimulating = false; 
        });

        document.getElementById('btn-save')?.addEventListener('click', () => { 
            localStorage.setItem('tf_data', JSON.stringify(this.sim.elements)); alert("Saved"); 
        });

        document.getElementById('btn-load')?.addEventListener('click', () => { 
            const data = localStorage.getItem('tf_data'); 
            if (data) { this.sim.elements = JSON.parse(data); alert("Loaded"); } 
        });
    }
}
