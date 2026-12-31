/** Health and respawn countdown, shared by everyone in a match. */
export class Life {
  health = 100
  respawnIn = 0
  private wait: number

  /** `wait`: seconds between death and respawn. */
  constructor(wait: number) {
    this.wait = wait
  }

  get dead() {
    return this.health === 0
  }

  hurt(damage: number) {
    if (this.dead) return
    this.health = Math.max(0, this.health - damage)
    if (this.dead) this.respawnIn = this.wait
  }

  heal(health: number) {
    if (!this.dead) this.health = Math.min(100, this.health + health)
  }

  /** Returns true on the frame the character comes back. */
  tick(dt: number) {
    if (!this.dead) return false
    this.respawnIn = Math.max(0, this.respawnIn - dt)
    if (this.respawnIn > 0) return false
    this.health = 100
    return true
  }
}
