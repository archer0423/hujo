/*******************************************
 * ██╗  ██╗ ██╗   ██╗      ██╗  ██████╗
 * ██║  ██║ ██║   ██║      ██║ ██╔═══██╗
 * ███████║ ██║   ██║      ██║ ██║   ██║
 * ██╔══██║ ██║   ██║ ██   ██║ ██║   ██║
 * ██║  ██║ ╚██████╔╝ ╚█████╔╝ ╚██████╔╝
 * ╚═╝  ╚═╝  ╚═════╝   ╚════╝   ╚═════╝
 * Copyright (c) 2026 archer0423
 *******************************************/
import { avClampVec, avDet, avDot, avIsSelf, avLengthSq } from './math';
import { AVLocalStrategy } from './strategy';
import type { AVLocalAgent, AVLocalOptions, AVVec2 } from './typings';

interface AVLine {
    point: AVVec2;
    direction: AVVec2;
}

const AV_ORCA_EPSILON = 1e-5;

/** 方案三-c：Optimal Reciprocal Collision Avoidance（ORCA 半平面线性规划） */
export class AVORCAStrategy extends AVLocalStrategy {
    public readonly name = 'orca';

    // public
    public computeVelocity(
        agent: AVLocalAgent,
        neighbors: readonly AVLocalAgent[],
        options?: AVLocalOptions,
    ): AVVec2 {
        const maxSpeed = Number.isFinite(agent.maxSpeed) && agent.maxSpeed > 0 ? agent.maxSpeed : 0;
        if (maxSpeed <= 0) return { x: 0, y: 0 };
        const dt = Number.isFinite(options?.dt) && options!.dt! > 0 ? options!.dt! : 0.25;
        const horizon = Number.isFinite(options?.timeHorizon) && options!.timeHorizon! > 0 ? options!.timeHorizon! : 2;
        const pref = avClampVec(agent.prefVelocity, maxSpeed);

        const lines: AVLine[] = [];
        for (const neighbor of neighbors) {
            if (avIsSelf(agent, neighbor)) continue;
            const line = this.__computeLine(agent, neighbor, horizon, dt);
            if (line !== null) lines.push(line);
        }
        if (lines.length === 0) return pref;

        const result: AVVec2 = { x: pref.x, y: pref.y };
        const failedLine = this.__linearProgram2(lines, maxSpeed, pref, false, result);
        if (failedLine < lines.length) {
            this.__linearProgram3(lines, failedLine, maxSpeed, result);
        }
        if (!Number.isFinite(result.x) || !Number.isFinite(result.y)) return pref;
        return avClampVec(result, maxSpeed);
    }

    // private
    private __computeLine(agent: AVLocalAgent, neighbor: AVLocalAgent, horizon: number, dt: number): AVLine | null {
        const relPos: AVVec2 = {
            x: neighbor.position.x - agent.position.x,
            y: neighbor.position.y - agent.position.y,
        };
        const relVel: AVVec2 = {
            x: agent.velocity.x - neighbor.velocity.x,
            y: agent.velocity.y - neighbor.velocity.y,
        };
        const distSq = avLengthSq(relPos);
        const radiusSum = Math.max(0, agent.radius) + Math.max(0, neighbor.radius);
        if (radiusSum <= 0 || !Number.isFinite(distSq)) return null;
        const radiusSq = radiusSum * radiusSum;

        let direction: AVVec2;
        let u: AVVec2;
        if (distSq > radiusSq) {
            const invHorizon = 1 / horizon;
            const w: AVVec2 = {
                x: relVel.x - invHorizon * relPos.x,
                y: relVel.y - invHorizon * relPos.y,
            };
            const wLengthSq = avLengthSq(w);
            const dotProduct1 = avDot(w, relPos);
            if (dotProduct1 < 0 && dotProduct1 * dotProduct1 > radiusSq * wLengthSq) {
                const wLength = Math.sqrt(wLengthSq);
                const unitW: AVVec2 = { x: w.x / wLength, y: w.y / wLength };
                direction = { x: unitW.y, y: -unitW.x };
                const scale = radiusSum * invHorizon - wLength;
                u = { x: scale * unitW.x, y: scale * unitW.y };
            } else {
                const leg = Math.sqrt(Math.max(0, distSq - radiusSq));
                if (avDet(relPos, w) > 0) {
                    direction = {
                        x: (relPos.x * leg - relPos.y * radiusSum) / distSq,
                        y: (relPos.x * radiusSum + relPos.y * leg) / distSq,
                    };
                } else {
                    direction = {
                        x: -(relPos.x * leg + relPos.y * radiusSum) / distSq,
                        y: -(-relPos.x * radiusSum + relPos.y * leg) / distSq,
                    };
                }
                const dotProduct2 = avDot(relVel, direction);
                u = {
                    x: dotProduct2 * direction.x - relVel.x,
                    y: dotProduct2 * direction.y - relVel.y,
                };
            }
        } else {
            const invDt = 1 / dt;
            const w: AVVec2 = {
                x: relVel.x - invDt * relPos.x,
                y: relVel.y - invDt * relPos.y,
            };
            const wLength = Math.sqrt(avLengthSq(w));
            let unitW: AVVec2;
            if (wLength <= AV_ORCA_EPSILON) {
                const relLen = Math.sqrt(distSq);
                unitW = relLen > AV_ORCA_EPSILON
                    ? { x: relPos.x / relLen, y: relPos.y / relLen }
                    : { x: 1, y: 0 };
            } else {
                unitW = { x: w.x / wLength, y: w.y / wLength };
            }
            direction = { x: unitW.y, y: -unitW.x };
            const scale = radiusSum * invDt - wLength;
            u = { x: scale * unitW.x, y: scale * unitW.y };
        }

        return {
            point: {
                x: agent.velocity.x + 0.5 * u.x,
                y: agent.velocity.y + 0.5 * u.y,
            },
            direction,
        };
    }

    /** 依次在每条 ORCA 边界线上求满足已处理半平面的最优点；返回失败行号或 lines.length */
    private __linearProgram2(
        lines: readonly AVLine[],
        radius: number,
        optVelocity: AVVec2,
        directionOpt: boolean,
        result: AVVec2,
    ): number {
        if (directionOpt) {
            result.x = optVelocity.x * radius;
            result.y = optVelocity.y * radius;
        } else if (avLengthSq(optVelocity) > radius * radius) {
            const len = Math.sqrt(avLengthSq(optVelocity));
            result.x = (optVelocity.x / len) * radius;
            result.y = (optVelocity.y / len) * radius;
        } else {
            result.x = optVelocity.x;
            result.y = optVelocity.y;
        }

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const violation = avDet(line.direction, {
                x: line.point.x - result.x,
                y: line.point.y - result.y,
            });
            if (violation > 0) {
                const prevX = result.x;
                const prevY = result.y;
                if (!this.__linearProgram1(lines, i, radius, optVelocity, directionOpt, result)) {
                    result.x = prevX;
                    result.y = prevY;
                    return i;
                }
            }
        }
        return lines.length;
    }

    /** 在最优点落在第 lineNo 条边界线上的前提下，求满足前面所有半平面与最大速度约束的最近点 */
    private __linearProgram1(
        lines: readonly AVLine[],
        lineNo: number,
        radius: number,
        optVelocity: AVVec2,
        directionOpt: boolean,
        result: AVVec2,
    ): boolean {
        const line = lines[lineNo];
        const dotProduct = avDot(line.point, line.direction);
        const discriminant =
            dotProduct * dotProduct + radius * radius - avLengthSq(line.point);
        if (discriminant < 0) return false;
        const sqrtDiscriminant = Math.sqrt(discriminant);
        let tLeft = -dotProduct - sqrtDiscriminant;
        let tRight = -dotProduct + sqrtDiscriminant;

        for (let i = 0; i < lineNo; i++) {
            const other = lines[i];
            const denominator = avDet(line.direction, other.direction);
            const numerator = avDet(other.direction, {
                x: line.point.x - other.point.x,
                y: line.point.y - other.point.y,
            });
            if (Math.abs(denominator) <= AV_ORCA_EPSILON) {
                if (numerator < 0) return false;
                continue;
            }
            const t = numerator / denominator;
            if (denominator >= 0) {
                if (t < tRight) tRight = t;
            } else if (t > tLeft) {
                tLeft = t;
            }
            if (tLeft > tRight) return false;
        }

        if (directionOpt) {
            const t = avDot(optVelocity, line.direction) > 0 ? tRight : tLeft;
            result.x = line.point.x + t * line.direction.x;
            result.y = line.point.y + t * line.direction.y;
        } else {
            const rawT = avDot(line.direction, {
                x: optVelocity.x - line.point.x,
                y: optVelocity.y - line.point.y,
            });
            const t = rawT < tLeft ? tLeft : rawT > tRight ? tRight : rawT;
            result.x = line.point.x + t * line.direction.x;
            result.y = line.point.y + t * line.direction.y;
        }
        return true;
    }

    /** 多条 ORCA 半平面无公共可行域时的回退：沿失败边界的交点构造投影直线重新求解 */
    private __linearProgram3(lines: readonly AVLine[], beginLine: number, radius: number, result: AVVec2): void {
        let distance = 0;
        for (let i = beginLine; i < lines.length; i++) {
            const lineI = lines[i];
            const violation = avDet(lineI.direction, {
                x: lineI.point.x - result.x,
                y: lineI.point.y - result.y,
            });
            if (violation <= distance) continue;

            const projLines: AVLine[] = [];
            for (let j = 0; j < i; j++) {
                const lineJ = lines[j];
                const determinant = avDet(lineI.direction, lineJ.direction);
                let point: AVVec2;
                if (Math.abs(determinant) <= AV_ORCA_EPSILON) {
                    if (avDot(lineI.direction, lineJ.direction) > 0) continue;
                    point = {
                        x: 0.5 * (lineI.point.x + lineJ.point.x),
                        y: 0.5 * (lineI.point.y + lineJ.point.y),
                    };
                } else {
                    const t = avDet(lineJ.direction, {
                        x: lineI.point.x - lineJ.point.x,
                        y: lineI.point.y - lineJ.point.y,
                    }) / determinant;
                    point = {
                        x: lineI.point.x + t * lineI.direction.x,
                        y: lineI.point.y + t * lineI.direction.y,
                    };
                }
                let direction: AVVec2 = {
                    x: lineJ.direction.x - lineI.direction.x,
                    y: lineJ.direction.y - lineI.direction.y,
                };
                const dirLen = Math.sqrt(avLengthSq(direction));
                if (dirLen <= AV_ORCA_EPSILON) {
                    direction = { x: -lineI.direction.y, y: lineI.direction.x };
                } else {
                    direction = { x: direction.x / dirLen, y: direction.y / dirLen };
                }
                projLines.push({ point, direction });
            }

            const prevX = result.x;
            const prevY = result.y;
            const optDirection: AVVec2 = { x: -lineI.direction.y, y: lineI.direction.x };
            if (this.__linearProgram2(projLines, radius, optDirection, true, result) < projLines.length) {
                result.x = prevX;
                result.y = prevY;
            }
            distance = avDet(lineI.direction, {
                x: lineI.point.x - result.x,
                y: lineI.point.y - result.y,
            });
        }
    }
}
