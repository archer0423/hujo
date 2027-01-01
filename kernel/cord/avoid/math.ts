/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import type { AVLocalAgent, AVLocalOptions, AVVec2 } from './typings';

/** 向量夹紧到最大长度，非法分量按 0 处理 */
export function avClampVec(v: AVVec2, maxSpeed: number): AVVec2 {
    const limit = Number.isFinite(maxSpeed) && maxSpeed > 0 ? maxSpeed : 0;
    if (limit <= 0) return { x: 0, y: 0 };
    const x = Number.isFinite(v.x) ? v.x : 0;
    const y = Number.isFinite(v.y) ? v.y : 0;
    const lenSq = x * x + y * y;
    if (!Number.isFinite(lenSq)) return { x: 0, y: 0 };
    if (lenSq <= limit * limit) return { x, y };
    const scale = limit / Math.sqrt(lenSq);
    return { x: x * scale, y: y * scale };
}

export function avLengthSq(v: AVVec2): number {
    return v.x * v.x + v.y * v.y;
}

export function avDet(a: AVVec2, b: AVVec2): number {
    return a.x * b.y - a.y * b.x;
}

export function avDot(a: AVVec2, b: AVVec2): number {
    return a.x * b.x + a.y * b.y;
}

/** 判断邻居是否为自身 */
export function avIsSelf(agent: AVLocalAgent, neighbor: AVLocalAgent): boolean {
    if (neighbor === agent) return true;
    return agent.id !== undefined && neighbor.id !== undefined && agent.id === neighbor.id;
}

/**
 * 计算相对位置 p 与相对速度 v 在时间视野内的最早碰撞时间。
 * 返回 Infinity 表示视野内不会碰撞；返回 0 表示当前已重叠且仍在接近。
 */
export function avCollisionTime(relPos: AVVec2, relVel: AVVec2, radius: number, horizon: number): number {
    const c = avLengthSq(relPos) - radius * radius;
    const dotPV = avDot(relPos, relVel);
    if (c <= 0) return dotPV >= 0 ? Infinity : 0;
    const a = avLengthSq(relVel);
    if (a <= 1e-12) return Infinity;
    const b = 2 * dotPV;
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0) return Infinity;
    const t = (-b - Math.sqrt(discriminant)) / (2 * a);
    if (t < 0 || t > horizon) return Infinity;
    return t;
}

/** VO / RVO2 共用的速度采样：在最大速度圆内采样并挑选最优安全速度 */
export function avSampleLocalVelocity(
    agent: AVLocalAgent,
    neighbors: readonly AVLocalAgent[],
    options: AVLocalOptions | undefined,
    reciprocal: boolean,
): AVVec2 {
    const maxSpeed = Number.isFinite(agent.maxSpeed) && agent.maxSpeed > 0 ? agent.maxSpeed : 0;
    if (maxSpeed <= 0) return { x: 0, y: 0 };
    const pref = avClampVec(agent.prefVelocity, maxSpeed);
    const horizon = Number.isFinite(options?.timeHorizon) && options!.timeHorizon! > 0 ? options!.timeHorizon! : 2;
    const rawSamples = options?.sampleCount;
    const sampleCount = Number.isFinite(rawSamples) && rawSamples! >= 8 ? Math.floor(rawSamples!) : 32;

    const candidates: AVVec2[] = [pref, { x: 0, y: 0 }, avClampVec(agent.velocity, maxSpeed)];
    const radii = [maxSpeed, maxSpeed * 0.5];
    for (let i = 0; i < sampleCount; i++) {
        const angle = (Math.PI * 2 * i) / sampleCount;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        for (const speed of radii) {
            candidates.push({ x: cos * speed, y: sin * speed });
        }
    }

    let bestSafe: AVVec2 | null = null;
    let bestSafeDistSq = Infinity;
    let bestFallback = pref;
    let bestFallbackTtc = -1;
    let bestFallbackDistSq = Infinity;

    for (const candidate of candidates) {
        let minTtc = Infinity;
        for (const neighbor of neighbors) {
            if (avIsSelf(agent, neighbor)) continue;
            const agentRadius = Number.isFinite(agent.radius) && agent.radius > 0 ? agent.radius : 0;
            const neighborRadius = Number.isFinite(neighbor.radius) && neighbor.radius > 0 ? neighbor.radius : 0;
            const combinedRadius = agentRadius + neighborRadius;
            if (combinedRadius <= 0) continue;
            const relPos: AVVec2 = {
                x: agent.position.x - neighbor.position.x,
                y: agent.position.y - neighbor.position.y,
            };
            const relVel: AVVec2 = reciprocal
                ? {
                    x: 2 * candidate.x - agent.velocity.x - neighbor.velocity.x,
                    y: 2 * candidate.y - agent.velocity.y - neighbor.velocity.y,
                }
                : {
                    x: candidate.x - neighbor.velocity.x,
                    y: candidate.y - neighbor.velocity.y,
                };
            const ttc = avCollisionTime(relPos, relVel, combinedRadius, horizon);
            if (ttc < minTtc) minTtc = ttc;
        }

        const distSq = (candidate.x - pref.x) ** 2 + (candidate.y - pref.y) ** 2;
        if (minTtc === Infinity) {
            if (distSq < bestSafeDistSq) {
                bestSafe = candidate;
                bestSafeDistSq = distSq;
            }
        } else if (minTtc > bestFallbackTtc || (minTtc === bestFallbackTtc && distSq < bestFallbackDistSq)) {
            bestFallback = candidate;
            bestFallbackTtc = minTtc;
            bestFallbackDistSq = distSq;
        }
    }

    return bestSafe ?? bestFallback;
}
