-- Roblox AI Studio Flow bridge plugin
-- Place this file in %LOCALAPPDATA%\Roblox\Plugins (Windows)
-- or ~/Documents/Roblox/Plugins (macOS), then restart Roblox Studio.

local HttpService = game:GetService("HttpService")
local Lighting = game:GetService("Lighting")
local ServerScriptService = game:GetService("ServerScriptService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local StarterPlayer = game:GetService("StarterPlayer")

local toolbar = plugin:CreateToolbar("Studio Flow")
local syncButton = toolbar:CreateButton("Studio Flow Sync", "รับแมพจาก Roblox AI Studio Flow", "")
syncButton.ClickableWhenViewportHidden = true

local widgetInfo = DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Float, false, false, 320, 220, 280, 180)
local widget = plugin:CreateDockWidgetPluginGui("StudioFlowBridge", widgetInfo)
widget.Title = "Studio Flow Sync"

local root = Instance.new("Frame")
root.Size = UDim2.fromScale(1, 1)
root.BackgroundColor3 = Color3.fromRGB(16, 23, 34)
root.Parent = widget

local function label(text, y)
	local l = Instance.new("TextLabel")
	l.BackgroundTransparency = 1
	l.Position = UDim2.fromOffset(12, y)
	l.Size = UDim2.new(1, -24, 0, 18)
	l.Font = Enum.Font.Gotham
	l.TextSize = 13
	l.TextXAlignment = Enum.TextXAlignment.Left
	l.TextColor3 = Color3.fromRGB(220, 230, 242)
	l.Text = text
	l.Parent = root
	return l
end

local function box(y, value)
	local b = Instance.new("TextBox")
	b.Position = UDim2.fromOffset(12, y)
	b.Size = UDim2.new(1, -24, 0, 28)
	b.BackgroundColor3 = Color3.fromRGB(11, 18, 27)
	b.TextColor3 = Color3.fromRGB(231, 238, 248)
	b.Font = Enum.Font.Gotham
	b.TextSize = 13
	b.ClearTextOnFocus = false
	b.Text = value
	b.Parent = root
	return b
end

label("Bridge URL", 10)
local urlBox = box(30, plugin:GetSetting("bridgeUrl") or "http://127.0.0.1:4848")
label("Sync Token", 66)
local tokenBox = box(86, plugin:GetSetting("syncToken") or "")
local status = label("รอการเชื่อมต่อ...", 126)
status.TextColor3 = Color3.fromRGB(142, 160, 184)

local enabled = plugin:GetSetting("enabled")
if enabled == nil then
	enabled = true
end

local function setStatus(text, ok)
	status.Text = text
	status.TextColor3 = ok and Color3.fromRGB(61, 214, 140) or Color3.fromRGB(240, 180, 41)
end

local function saveSettings()
	plugin:SetSetting("bridgeUrl", urlBox.Text)
	plugin:SetSetting("syncToken", tokenBox.Text)
	plugin:SetSetting("enabled", enabled)
end

urlBox.FocusLost:Connect(saveSettings)
tokenBox.FocusLost:Connect(saveSettings)

syncButton.Click:Connect(function()
	enabled = not enabled
	saveSettings()
	widget.Enabled = true
	setStatus(enabled and "กำลังรอแมพจากเว็บ..." or "หยุดซิงก์แล้ว", enabled)
end)

local function hexColor(hex)
	hex = tostring(hex or "#ffffff"):gsub("#", "")
	if #hex == 3 then
		hex = hex:sub(1, 1):rep(2) .. hex:sub(2, 2):rep(2) .. hex:sub(3, 3):rep(2)
	end
	local n = tonumber(hex, 16) or 0xffffff
	return Color3.fromRGB(bit32.rshift(n, 16), bit32.band(bit32.rshift(n, 8), 255), bit32.band(n, 255))
end

local function materialOf(name)
	local ok, mat = pcall(function()
		return Enum.Material[name]
	end)
	if ok and mat then
		return mat
	end
	return Enum.Material.SmoothPlastic
end

local function parentFor(scriptInfo)
	if scriptInfo.className == "ModuleScript" or scriptInfo.parent == "ReplicatedStorage" then
		return ReplicatedStorage
	end
	if scriptInfo.className == "LocalScript" or scriptInfo.parent == "StarterPlayerScripts" then
		return StarterPlayer:FindFirstChild("StarterPlayerScripts") or StarterPlayer
	end
	return ServerScriptService
end

local function clearNamed(parent, name)
	local existing = parent:FindFirstChild(name)
	if existing then
		existing:Destroy()
	end
end

local function applyLighting(bundle)
	local ambient = hexColor(bundle.ambient or "#8ea0d8")
	local fog = hexColor(bundle.fog or "#1a1630")
	Lighting.Ambient = ambient
	Lighting.OutdoorAmbient = ambient

	local atmosphere = Lighting:FindFirstChildOfClass("Atmosphere") or Instance.new("Atmosphere")
	atmosphere.Density = bundle.theme == "dungeon" and 0.42 or 0.24
	atmosphere.Color = fog
	atmosphere.Decay = fog
	atmosphere.Haze = bundle.theme == "dungeon" and 2.1 or 1.1
	atmosphere.Parent = Lighting

	local bloom = Lighting:FindFirstChildOfClass("BloomEffect") or Instance.new("BloomEffect")
	bloom.Intensity = bundle.theme == "cyber" and 1.05 or 0.85
	bloom.Size = 28
	bloom.Threshold = 0.85
	bloom.Parent = Lighting

	local cc = Lighting:FindFirstChildOfClass("ColorCorrectionEffect") or Instance.new("ColorCorrectionEffect")
	cc.Saturation = bundle.theme == "cyber" and 0.16 or 0.08
	cc.Contrast = 0.08
	cc.Parent = Lighting

	local sky = Lighting:FindFirstChildOfClass("Sky") or Instance.new("Sky")
	sky.Parent = Lighting
end

local function buildBundle(bundle)
	local mapName = tostring(bundle.mapName or "StudioFlowMap")
	clearNamed(workspace, mapName)

	local model = Instance.new("Model")
	model.Name = mapName
	model.Parent = workspace

	local partCount = 0
	for _, part in ipairs(bundle.parts or {}) do
		local p = Instance.new("Part")
		p.Name = tostring(part.name or "Part")
		p.Anchored = part.anchored ~= false
		p.CanCollide = part.canCollide ~= false
		p.Transparency = tonumber(part.transparency) or 0
		p.Material = materialOf(part.material)
		p.Color = hexColor(part.color)
		local size = part.size or { 4, 1, 4 }
		local pos = part.position or { 0, 0, 0 }
		p.Size = Vector3.new(size[1] or 4, size[2] or 1, size[3] or 4)
		p.Position = Vector3.new(pos[1] or 0, pos[2] or 0, pos[3] or 0)
		if part.shape == "ball" then
			p.Shape = Enum.PartType.Ball
		elseif part.shape == "cylinder" then
			p.Shape = Enum.PartType.Cylinder
		end
		p.TopSurface = Enum.SurfaceType.Smooth
		p.BottomSurface = Enum.SurfaceType.Smooth
		p.Parent = model
		partCount += 1
	end

	local vfxCount = 0
	for _, light in ipairs(bundle.lights or {}) do
		local host = Instance.new("Part")
		host.Name = tostring(light.name or "Light")
		host.Anchored = true
		host.CanCollide = false
		host.Transparency = 1
		host.Size = Vector3.new(0.4, 0.4, 0.4)
		local pos = light.position or { 0, 4, 0 }
		host.Position = Vector3.new(pos[1] or 0, pos[2] or 4, pos[3] or 0)
		host.Parent = model
		local point = Instance.new("PointLight")
		point.Color = hexColor(light.color)
		point.Brightness = tonumber(light.brightness) or 2
		point.Range = tonumber(light.range) or 20
		point.Parent = host
		vfxCount += 1
	end

	for _, emitter in ipairs(bundle.emitters or {}) do
		local host = Instance.new("Part")
		host.Name = tostring(emitter.name or "Emitter")
		host.Anchored = true
		host.CanCollide = false
		host.Transparency = 1
		host.Size = Vector3.new(1, 1, 1)
		local pos = emitter.position or { 0, 3, 0 }
		host.Position = Vector3.new(pos[1] or 0, pos[2] or 3, pos[3] or 0)
		host.Parent = model
		local pe = Instance.new("ParticleEmitter")
		pe.Rate = tonumber(emitter.rate) or 12
		pe.Lifetime = NumberRange.new(1.1, 2.3)
		pe.Speed = NumberRange.new(1.2, 3.6)
		pe.LightEmission = 0.7
		pe.Color = ColorSequence.new(hexColor(emitter.color))
		pe.Parent = host
		vfxCount += 1
	end

	applyLighting(bundle)
	vfxCount += 4

	local scriptCount = 0
	local scripts = bundle.scripts or {}
	if bundle.vfxScript and bundle.vfxScript ~= "" then
		table.insert(scripts, {
			name = "AtmosphereFX",
			className = "Script",
			parent = "ServerScriptService",
			source = bundle.vfxScript,
		})
	end
	for _, info in ipairs(scripts) do
		local parent = parentFor(info)
		clearNamed(parent, info.name)
		local className = info.className or "Script"
		local inst = Instance.new(className)
		inst.Name = tostring(info.name or "GeneratedScript")
		inst.Source = tostring(info.source or "")
		inst.Parent = parent
		scriptCount += 1
	end

	return partCount, scriptCount, vfxCount
end

local function request(method, path, body)
	local url = (urlBox.Text:gsub("/$", "")) .. path
	local token = tokenBox.Text
	local join = path:find("?", 1, true) and "&" or "?"
	url = url .. join .. "token=" .. HttpService:UrlEncode(token)
	local response = HttpService:RequestAsync({
		Url = url,
		Method = method,
		Headers = {
			["Content-Type"] = "application/json",
			["X-Studio-Flow-Token"] = token,
		},
		Body = body and HttpService:JSONEncode(body) or nil,
	})
	if not response.Success then
		error(("HTTP %s"):format(tostring(response.StatusCode)))
	end
	if response.Body and response.Body ~= "" then
		return HttpService:JSONDecode(response.Body)
	end
	return {}
end

task.spawn(function()
	while true do
		if enabled and tokenBox.Text ~= "" then
			local ok, result = pcall(function()
				return request("GET", "/poll")
			end)
			if ok then
				if result.bundle then
					local built, parts, scripts, vfx = pcall(buildBundle, result.bundle)
					if built then
						pcall(function()
							request("POST", "/ack", {
								id = result.bundle.id,
								ok = true,
								parts = parts,
								scripts = scripts,
								vfx = vfx,
							})
						end)
						setStatus(("สร้างแล้ว %d Parts, %d Scripts, %d VFX"):format(parts, scripts, vfx), true)
					else
						pcall(function()
							request("POST", "/ack", {
								id = result.bundle.id,
								ok = false,
								error = tostring(parts),
							})
						end)
						setStatus("สร้างแมพไม่สำเร็จ", false)
					end
				else
					setStatus("เชื่อมต่อแล้ว รอคำสั่งจากเว็บ", true)
				end
			else
				setStatus("ยังต่อ bridge ไม่ได้", false)
			end
		end
		task.wait(1.2)
	end
end)

print("[Studio Flow] plugin ready")
