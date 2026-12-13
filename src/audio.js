const preferenceKey = "paper-boats:sound";
const defaults = { master: false, ambience: true, effects: true };
function preferences() {
  try {
    return {
      ...defaults,
      ...JSON.parse(localStorage.getItem(preferenceKey) || "{}"),
    };
  } catch {
    return { ...defaults };
  }
}

export class Soundscape {
  settings = preferences();
  buffers = new Map();
  lastWater = 0;
  consent = false;

  constructor(onChange) {
    this.onChange = onChange;
    this.visibility = () => this.apply();
    document.addEventListener("visibilitychange", this.visibility);
  }

  async set(option, value) {
    this.settings[option] = value;
    this.consent = true;
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(this.settings));
    } catch {
      /* storage is optional */
    }
    await this.apply();
    this.onChange();
  }

  async unlock() {
    if (!this.settings.master || this.consent) return;
    this.consent = true;
    await this.apply();
  }

  async apply() {
    if (!this.consent || !this.settings.master || document.hidden) {
      if (this.context && this.context.state === "running") {
        this.master.gain.setTargetAtTime(0, this.context.currentTime, 0.075);
        clearTimeout(this.suspendTimer);
        this.suspendTimer = setTimeout(() => {
          if (!this.settings.master || document.hidden)
            void this.context.suspend().catch(() => {});
        }, 370);
      }
      clearTimeout(this.gullTimer);
      this.gullTimer = undefined;
      return;
    }
    clearTimeout(this.suspendTimer);
    try {
      if (!this.context) this.initialize();
      await this.context.resume();
    } catch {
      this.settings.master = false;
      this.onChange();
      return;
    }
    if (!this.settings.master || document.hidden) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(0.76, now, 0.1);
    this.ambient.gain.setTargetAtTime(
      this.settings.ambience ? 0.42 : 0,
      now,
      0.12,
    );
    this.effects.gain.setTargetAtTime(
      this.settings.effects ? 0.78 : 0,
      now,
      0.09,
    );
    if (this.settings.ambience) {
      if (!this.ocean && !this.loading) void this.startOcean();
      if (!this.gullTimer) this.planGull();
    } else {
      clearTimeout(this.gullTimer);
      this.gullTimer = undefined;
    }
  }

  initialize() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error("Web Audio is unavailable");
    this.context = new Audio();
    const ctx = this.context;
    this.master = ctx.createGain();
    this.ambient = ctx.createGain();
    this.effects = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    this.ambient.connect(this.master);
    this.effects.connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    let low = 0;
    for (let i = 0; i < samples.length; i++) {
      const white = Math.random() * 2 - 1;
      low = 0.92 * low + 0.08 * white;
      samples[i] = 0.44 * white + 0.72 * low;
    }
  }

  load(asset) {
    if (!this.buffers.has(asset)) {
      const request = fetch(`/audio/${asset}.mp3`)
        .then((response) => {
          if (!response.ok) throw new Error("Audio unavailable");
          return response.arrayBuffer();
        })
        .then((bytes) => this.context.decodeAudioData(bytes))
        .catch((error) => {
          this.buffers.delete(asset);
          throw error;
        });
      this.buffers.set(asset, request);
    }
    return this.buffers.get(asset);
  }

  async startOcean() {
    this.loading = true;
    try {
      const source = await this.load("lapping");
      const ctx = this.context;
      const overlap = Math.floor(source.sampleRate * 3);
      const length = source.length - overlap;
      const loop = ctx.createBuffer(
        source.numberOfChannels,
        length,
        source.sampleRate,
      );
      for (let channel = 0; channel < loop.numberOfChannels; channel++) {
        const samples = source.getChannelData(channel);
        const output = loop.getChannelData(channel);
        output.set(samples.subarray(0, length));
        for (let i = 0; i < overlap; i++) {
          const phase = ((i / overlap) * Math.PI) / 2;
          output[i] =
            Math.sin(phase) * samples[i] +
            Math.cos(phase) * samples[length + i];
        }
      }

      this.ocean = ctx.createBufferSource();
      this.ocean.buffer = loop;
      this.ocean.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 3100;
      this.ocean.connect(filter).connect(this.ambient);
      this.ocean.start(0, 7);
      this.buffers.delete("lapping");
    } catch {
      if (this.context?.state !== "closed") {
        const ctx = this.context;
        this.ocean = ctx.createBufferSource();
        this.ocean.buffer = this.noise;
        this.ocean.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 245;
        const level = ctx.createGain();
        level.gain.value = 0.23;
        this.ocean.connect(filter).connect(level).connect(this.ambient);
        this.ocean.start();
      }
    } finally {
      this.loading = false;
    }
  }

  planGull() {
    this.gullTimer = setTimeout(
      async () => {
        this.gullTimer = undefined;
        if (!this.settings.master || !this.settings.ambience || document.hidden)
          return;
        try {
          const asset =
            this.lastGull === "gull-steaq" ? "gull-nigelcoop" : "gull-steaq";
          this.lastGull = asset;
          const buffer = await this.load(asset);
          if (
            !this.settings.master ||
            !this.settings.ambience ||
            document.hidden
          )
            return;
          const delay = 0.8 + Math.random() * 0.7;
          const start = this.context.currentTime;
          const gull = this.context.createBufferSource();
          const distance = this.context.createBiquadFilter();
          const volume = this.context.createGain();
          const pan = this.context.createStereoPanner();
          gull.buffer = buffer;
          gull.playbackRate.value = 0.87 + Math.random() * 0.22;
          distance.type = "lowpass";
          distance.frequency.value = 1180 + Math.random() * 820;
          pan.pan.value = Math.random() * 1.2 - 0.6;
          volume.gain.value = 0.078 + Math.random() * 0.07;
          gull
            .connect(distance)
            .connect(volume)
            .connect(pan)
            .connect(this.ambient);
          gull.start(start + delay);
          gull.addEventListener(
            "ended",
            () => {
              gull.disconnect();
              distance.disconnect();
              volume.disconnect();
              pan.disconnect();
            },
            { once: true },
          );
        } catch {
          /* the ambience remains continuous if a gull asset fails */
        }
        if (
          !this.gullTimer &&
          this.settings.master &&
          this.settings.ambience &&
          !document.hidden
        )
          this.planGull();
      },
      35000 + Math.random() * 79000,
    );
  }

  play(kind) {
    if (
      !this.settings.master ||
      !this.settings.effects ||
      this.context?.state !== "running" ||
      document.hidden
    )
      return;
    const ctx = this.context;
    const water = ["ripple", "place", "pickup"].includes(kind);
    const start = ctx.currentTime;
    if (water && start - this.lastWater < 0.085) return;
    if (water) this.lastWater = start;
    const length = kind === "ripple" ? 0.18 : kind === "crease" ? 0.125 : 0.28;
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.playbackRate.value = 0.83 + Math.random() * 0.32;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(water ? 950 : 2850, start);
    filter.frequency.exponentialRampToValueAtTime(
      water ? 240 : 620,
      start + length,
    );
    filter.Q.value = water ? 0.68 : 0.84;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(
      kind === "ripple" ? 0.09 : 0.18,
      start + 0.022,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(filter).connect(gain).connect(this.effects);
    source.start(start, Math.random());
    source.stop(start + length + 0.03);
    source.addEventListener(
      "ended",
      () => {
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
      },
      { once: true },
    );
  }

  dispose() {
    document.removeEventListener("visibilitychange", this.visibility);
    clearTimeout(this.gullTimer);
    clearTimeout(this.suspendTimer);
    void this.context?.close().catch(() => {});
  }
}
