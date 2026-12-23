/** Calls the worker's methods. */
import type { Methods } from "./worker.ts"

type Result<Name extends keyof Methods> = Awaited<ReturnType<Methods[Name]>>

export function startWorker(url: string) {
  const worker = new Worker(url, { type: "module" })
  const waiting = new Map<number, PromiseWithResolvers<unknown>>()
  let calls = 0
  worker.onmessage = ({ data: [id, result, error] }: MessageEvent) => {
    const call = waiting.get(id)
    waiting.delete(id)
    if (error === undefined) call?.resolve(result)
    else call?.reject(new Error(error))
  }
  worker.onerror = ({ message }) => {
    for (const call of waiting.values()) call.reject(new Error(message || "The worker failed."))
    waiting.clear()
  }
  return <Name extends keyof Methods>(name: Name, ...args: Parameters<Methods[Name]>) => {
    const call = Promise.withResolvers<unknown>()
    waiting.set(++calls, call)
    worker.postMessage([calls, name, args])
    return call.promise as Promise<Result<Name>>
  }
}
