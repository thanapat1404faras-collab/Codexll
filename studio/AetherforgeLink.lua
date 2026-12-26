local function createScene(data)
 local m=Instance.new("Model")
 m.Name=data.name
 local function part(p)
  local a=Instance.new(if p.shape=="wedge" then "WedgePart" else "Part")
  if p.shape=="ball" then a.Shape=Enum.PartType.Ball end
  if p.shape=="cylinder" then a.Shape=Enum.PartType.Cylinder end
  a.Name=p.name
  a.Anchored=true
  a.Size=Vector3.new(unpack(p.size or {1,1,1}))
  a.CFrame=CFrame.new(unpack(p.position))*CFrame.Angles(0,math.rad(p.rotationY or 0),0)
  a.Material=Enum.Material[p.material or "SmoothPlastic"]
  a.Color=Color3.fromHex(p.color)
  a.Transparency=p.transparency or 0
  a.CanCollide=p.canCollide~=false
  a.Parent=m
  return a
 end
 for _,p in data.parts do part(p) end
 for _,group in {data.lights,data.emitters} do
  for _,p in group do
   local a=part(p)
   a.Transparency=1
   a.CanCollide=false
   if p.range then
    local l=Instance.new("PointLight")
    l.Color=a.Color
    l.Brightness=p.brightness
    l.Range=p.range
    l.Parent=a
   else
    local e=Instance.new("ParticleEmitter")
    e.Color=ColorSequence.new(a.Color)
    e.Rate=p.rate
    e.Lifetime=NumberRange.new(1,2)
    e.LightEmission=0.65
    e.Parent=a
   end
  end
 end
 return m
end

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
