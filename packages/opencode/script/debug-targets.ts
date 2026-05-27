const singleFlag = process.argv.includes("--single")
const baselineFlag = process.argv.includes("--baseline")
const allTargets = [
  { os: "linux", arch: "x64" },
  { os: "linux", arch: "x64", avx2: false },
  { os: "linux", arch: "x64", abi: "musl" },
]
const targets = allTargets.filter((item) => {
  if (item.os !== process.platform || item.arch !== process.arch) return false
  if (item.avx2 === false) return baselineFlag
  if (item.abi !== undefined) return false
  return true
})
console.log("platform:", process.platform, "arch:", process.arch)
console.log("single:", singleFlag, "baseline:", baselineFlag)
console.log("targets count:", targets.length)
targets.forEach(t => console.log(JSON.stringify(t)))
