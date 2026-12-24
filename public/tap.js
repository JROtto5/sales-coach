// Turns whatever the microphone gives us into 16 kHz mono blocks of 512 samples.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Float32Array(512); this.n = 0; this.ratio = sampleRate / 16000; this.acc = 0; this.cnt = 0; this.pos = 0 }
  process([input]) {
    const ch = input && input[0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      let v = 0
      for (let c = 0; c < input.length; c++) v += input[c][i]
      this.acc += v / input.length; this.cnt++; this.pos++
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio
        this.out[this.n++] = this.acc / this.cnt; this.acc = 0; this.cnt = 0
        if (this.n === 512) { this.port.postMessage(this.out, [this.out.buffer]); this.out = new Float32Array(512); this.n = 0 }
      }
    }
    return true
  }
}
registerProcessor('tap', Tap)
