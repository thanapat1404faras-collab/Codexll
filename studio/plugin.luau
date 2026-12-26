-- Built with import.luau by scripts/studio.mjs
local toolbar=plugin:CreateToolbar("Aetherforge")
local button=toolbar:CreateButton("AetherforgeLink","Import the queued Aetherforge scene","","Import scene")
local http=game:GetService("HttpService")
local history=game:GetService("ChangeHistoryService")
local busy=false
button.Click:Connect(function()
 if busy or game:GetService("RunService"):IsRunning() then return end
 busy=true
 local ok,err=pcall(function()
  local raw=http:GetAsync("http://127.0.0.1:4320/scene",true,{["X-Aetherforge"]="Studio"})
  assert(#raw<=160000,"Scene too large")
  local data=http:JSONDecode(raw)
  assert(#data.parts<=400 and #data.lights<=32 and #data.emitters<=32,"Too many objects")
  local model=createScene(data)
  local rec=assert(history:TryBeginRecording("Import Aetherforge scene"))
  local added,problem=pcall(function() model.Parent=workspace end)
  history:FinishRecording(rec,if added then Enum.FinishRecordingOperation.Commit else Enum.FinishRecordingOperation.Cancel)
  if not added then model:Destroy() error(problem) end
  game:GetService("Selection"):Set({model})
 end)
 busy=false
 if not ok then warn("Aetherforge Link: queue a scene in the local app first. ",err) end
end)
