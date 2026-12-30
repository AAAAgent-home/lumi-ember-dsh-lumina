# Lumina Native Window/1
# Windows PowerShell 5.1. A local, non-networked view only. No commands,
# paths, credentials or configuration are accepted from messages.
$ErrorActionPreference = 'Stop'
$stage = 'dependency'
trap {
    [Console]::Error.WriteLine('LUMINA_NATIVE ' + $stage + '-' + $_.Exception.GetBaseException().HResult.ToString('X8'))
    exit 1
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$stage = 'initialization'
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false)

$utf8 = New-Object System.Text.UTF8Encoding($false)
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$writer = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$writer.AutoFlush = $true
$state = @{
    id = ''; project = ''; online = $false; canSend = $false; busy = $false; ending = $false
    sidebar = $false; updating = $false; drafts = [Collections.Hashtable]::new([StringComparer]::Ordinal); items = @(); projects = @()
    waiting = $null; pending = 0; run = $false; history = $false; earlier = 0
    read = $null; detached = $null; status = '正在连接 DSH 主窗…'
    ready = $false; reported = $null; confirming = $false; requestClose = $false
    draftChanged = $false
}
function Send-ViewEvent($Message) {
    if ($state.ending) { return }
    try { $writer.WriteLine((ConvertTo-Json -InputObject $Message -Compress -Depth 4)) }
    catch { $state.ending = $true; $form.Close() }
}
function Test-ViewDraft {
    if ($composer.TextLength -gt 0) { return $true }
    foreach ($key in $state.drafts.Keys) {
        if ($key -cne $state.id -and $state.drafts[$key]) { return $true }
    }
    return $false
}
function Publish-ViewState {
    if (-not $state.ready -or $state.ending -or $form.IsDisposed -or -not $form.IsHandleCreated) { return }
    $visible = $form.Visible -and $form.WindowState -ne 'Minimized'
    $focused = $visible -and -not $state.confirming -and [Windows.Forms.Form]::ActiveForm -eq $form
    $draft = Test-ViewDraft
    $device = [Windows.Forms.Screen]::FromHandle($form.Handle).DeviceName
    $last = $state.reported
    if ($last -and $last.visible -eq $visible -and $last.focused -eq $focused -and
        $last.draft -eq $draft -and $last.screen -ceq $device) { return }
    $state.reported = [ordered]@{type='windowState';visible=$visible;focused=$focused;draft=$draft;screen=$device}
    Send-ViewEvent $state.reported
}
function Test-ViewPlacement($Packet) {
    if ($Packet -isnot [pscustomobject] -or $Packet.type -isnot [string] -or $Packet.type -cne 'placement' -or
        $Packet.action -isnot [string] -or $Packet.action -cnotin @('focus','minimize','close') -or
        ($Packet.slot -isnot [int] -and $Packet.slot -isnot [long]) -or
        ($Packet.total -isnot [int] -and $Packet.total -isnot [long]) -or
        $Packet.slot -ne 0 -or $Packet.total -ne 1) { return $false }
    foreach ($field in $Packet.PSObject.Properties.Name) {
        if ($field -cnotin @('type','action','slot','total')) { return $false }
    }
    return $true
}
function Invoke-ViewPlacement($Packet) {
    if (-not $state.ready -or $state.ending -or $state.confirming -or $state.requestClose -or -not (Test-ViewPlacement $Packet)) { return }
    switch -CaseSensitive ($Packet.action) {
        'focus' {
            if ($form.WindowState -eq 'Minimized') { $form.WindowState = 'Normal' }
            $form.Activate()
        }
        'minimize' { $form.WindowState = 'Minimized' }
        'close' {
            # A management request follows the same confirmation as the X.
            # In particular it must not mark the renderer as ending.
            $state.requestClose = $true
            try { $form.Close() } finally { $state.requestClose = $false }
        }
    }
    Publish-ViewState
}
function New-ViewControl($Parent, $Kind, $ControlName, $Caption) {
    $control = New-Object ('System.Windows.Forms.' + $Kind)
    $control.Name = $ControlName
    $control.Text = $Caption
    $control.AccessibleName = $Caption
    $control.ForeColor = $ink
    $Parent.Controls.Add($control)
    return $control
}
function New-ViewButton($Parent, $ControlName, $Caption) {
    $control = New-ViewControl $Parent 'Button' $ControlName $Caption
    $control.FlatStyle = 'Flat'
    $control.FlatAppearance.BorderSize = 0
    $control.FlatAppearance.MouseOverBackColor = $hover
    $control.BackColor = $soft
    $control.Cursor = 'Hand'
    return $control
}
function New-ViewLabel($Parent, $ControlName, $Caption) {
    $control = New-ViewControl $Parent 'Label' $ControlName $Caption
    $control.TextAlign = 'MiddleLeft'
    $control.AutoEllipsis = $true
    $control.UseMnemonic = $false
    return $control
}
function Convert-ViewColor($Hex) { return [Drawing.ColorTranslator]::FromHtml($Hex) }
$paper = Convert-ViewColor '#FCFBF8'
$ink = Convert-ViewColor '#292720'
$muted = Convert-ViewColor '#726C60'
$soft = Convert-ViewColor '#EEEAE1'
$hover = Convert-ViewColor '#E5DFD3'
$accent = Convert-ViewColor '#97510D'
$positive = Convert-ViewColor '#196347'

$form = New-Object System.Windows.Forms.Form
$form.Name = 'LuminaWindow'
$form.AccessibleName = '流眄独立会话'
$form.Text = '流眄 · 正在连接'
$form.AutoScaleMode = 'None'
$form.StartPosition = 'WindowsDefaultLocation'
$form.Font = New-Object Drawing.Font('Microsoft YaHei UI', 9)
$form.BackColor = $paper
$form.ShowInTaskbar = $true
$form.ShowIcon = $false
$scale = [Math]::Max(1, ($form.Font.GetHeight() / 16.0))
function Measure-View($Number) { return [int][Math]::Round($Number * $scale) }
function Set-ViewPosition($Control,$X,$Y,$Width,$Height) {
    $Control.SetBounds((Measure-View $X), (Measure-View $Y), (Measure-View $Width), (Measure-View $Height))
}
$form.MinimumSize = New-Object Drawing.Size((Measure-View 460),(Measure-View 470))
$screen = [Windows.Forms.Screen]::FromControl($form).WorkingArea
$form.ClientSize = New-Object Drawing.Size(([Math]::Min((Measure-View 674),$screen.Width-40)),([Math]::Min((Measure-View 680),$screen.Height-60)))
$side = New-ViewControl $form 'Panel' 'workspace' ''
$side.BackColor = (Convert-ViewColor '#F3F0E8')
$side.Visible = $false
$main = New-ViewControl $form 'Panel' 'conversation' ''
$menu = New-ViewButton $main 'toggleWorkspace' '展开项目'
$title = New-ViewLabel $main 'title' '正在打开会话'
$title.Font = New-Object Drawing.Font('Microsoft YaHei UI', 11,[Drawing.FontStyle]::Bold)
$toMain = New-ViewButton $main 'openMain' '回到主窗'
$badge = New-ViewLabel $main 'activity' '正在连接…'
$badge.ForeColor = $muted
$older = New-ViewButton $main 'earlier' '更早'
$latest = New-ViewButton $main 'latest' '最新'
$reload = New-ViewButton $main 'refresh' '刷新'
$history = New-ViewControl $main 'RichTextBox' 'transcript' ''
$history.AccessibleName = '会话正文'
$history.ReadOnly = $true
$history.DetectUrls = $false
$history.BackColor = $paper
$history.BorderStyle = 'None'
$history.Font = New-Object Drawing.Font('Microsoft YaHei UI', 10)
$history.ScrollBars = 'Vertical'
$history.HideSelection = $false
$status = New-ViewLabel $main 'status' $state.status
$status.ForeColor = $accent
$composer = New-ViewControl $main 'TextBox' 'composer' ''
$composer.AccessibleName = '本窗草稿'
$composer.Multiline = $true
$composer.AcceptsReturn = $true
$composer.MaxLength = 12000
$composer.BorderStyle = 'FixedSingle'
$composer.ScrollBars = 'Vertical'
$composer.Font = $history.Font
$hint = New-ViewLabel $main 'hint' '草稿仅存本窗  ·  Ctrl + Enter 发送'
$hint.ForeColor = $muted
$send = New-ViewButton $main 'send' '发送'
$send.BackColor = $accent
$send.ForeColor = [Drawing.Color]::White
$send.FlatAppearance.MouseOverBackColor = (Convert-ViewColor '#743D09')

$heading = New-ViewLabel $side 'heading' '工作区'
$heading.Font = $title.Font
$projects = New-ViewControl $side 'ComboBox' 'projects' ''
$projects.AccessibleName = '新会话所属项目'
$projects.DropDownStyle = 'DropDownList'
$create = New-ViewButton $side 'newSession' '＋  新建会话'
$create.BackColor = (Convert-ViewColor '#E9D9BF')
$query = New-ViewControl $side 'TextBox' 'search' ''
$query.AccessibleName = '查找会话'
$query.MaxLength = 120
$find = New-ViewButton $side 'find' '查找'
$sessions = New-ViewControl $side 'ListBox' 'sessions' ''
$sessions.AccessibleName = '切换会话'
$sessions.BorderStyle = 'None'
$sessions.BackColor = $side.BackColor
$sessions.IntegralHeight = $false
$sessions.HorizontalScrollbar = $true
$sessions.ItemHeight = (Measure-View 27)
$sessions.DrawMode = 'OwnerDrawFixed'
$sessions.add_DrawItem({
    param($sender, $e)
    if ($e.Index -lt 0 -or $e.Index -ge $sender.Items.Count) { return }
    $bg = $side.BackColor
    if (($e.State -band [Windows.Forms.DrawItemState]::Selected) -ne 0) { $bg = $hover }
    $brush = New-Object Drawing.SolidBrush($bg)
    try { $e.Graphics.FillRectangle($brush,$e.Bounds) } finally { $brush.Dispose() }
    $flags = [Windows.Forms.TextFormatFlags]'Left, VerticalCenter, EndEllipsis, NoPrefix, SingleLine'
    [Windows.Forms.TextRenderer]::DrawText($e.Graphics,[string]$sender.Items[$e.Index],$sender.Font,$e.Bounds,$ink,$flags)
})
$previous = New-ViewButton $side 'previousPage' '上一页'
$page = New-ViewLabel $side 'page' ''
$page.TextAlign = 'MiddleCenter'
$next = New-ViewButton $side 'nextPage' '下一页'

function Update-ViewLayout {
    if ($form.WindowState -eq 'Minimized') { return }
    $w = [int]($form.ClientSize.Width / $scale)
    $h = [int]($form.ClientSize.Height / $scale)
    $sw = 0
    if ($state.sidebar) { $sw = 254 }
    $mw = $w - $sw
    $main.SuspendLayout()
    $side.SuspendLayout()
    Set-ViewPosition $side 0 0 $sw $h
    Set-ViewPosition $main $sw 0 $mw $h
    Set-ViewPosition $menu 16 16 78 30
    Set-ViewPosition $title 106 13 ($mw - 244) 34
    Set-ViewPosition $toMain ($mw-130) 16 114 30
    Set-ViewPosition $badge 17 53 ($mw-226) 26
    Set-ViewPosition $older ($mw-190) 53 54 26
    Set-ViewPosition $latest ($mw-130) 53 54 26
    Set-ViewPosition $reload ($mw-70) 53 54 26
    Set-ViewPosition $history 20 94 ($mw-38) ($h-283)
    Set-ViewPosition $status 17 ($h-181) ($mw-34) 29
    Set-ViewPosition $composer 17 ($h-148) ($mw-34) 85
    Set-ViewPosition $hint 17 ($h-51) ($mw-136) 34
    Set-ViewPosition $send ($mw-106) ($h-51) 89 34
    Set-ViewPosition $heading 15 15 220 30
    Set-ViewPosition $projects 15 55 224 28
    Set-ViewPosition $create 15 90 224 33
    Set-ViewPosition $query 15 143 161 26
    Set-ViewPosition $find 182 141 57 27
    Set-ViewPosition $sessions 15 183 224 ($h-242)
    Set-ViewPosition $previous 15 ($h-46) 64 30
    Set-ViewPosition $page 79 ($h-46) 96 30
    Set-ViewPosition $next 175 ($h-46) 64 30
    $side.ResumeLayout()
    $main.ResumeLayout()
}
function Update-ViewActions {
    $ready = $state.online -and -not $state.busy -and $state.id.Length -gt 0
    $send.Enabled = $ready -and $state.canSend -and $composer.Text.Trim().Length -gt 0
    if ($send.Enabled) { $send.BackColor = $accent } else { $send.BackColor = $soft }
    $composer.ReadOnly = $state.busy -or $state.id.Length -eq 0
    $sessions.Enabled = $ready
    $toMain.Enabled = $ready
    $create.Enabled = $ready -and $projects.SelectedIndex -ge 0
    $reload.Enabled = $ready
    $older.Enabled = $ready -and $state.earlier -gt 0
    $latest.Enabled = $ready -and $state.history
    $toMain.Text = '回到主窗'
    if ($state.pending -gt 0) { $toMain.Text = '转到主窗处理' }
    $status.Text = $state.status
    $status.ForeColor = $accent
    if (-not $state.online) {
        $status.Text = '正在连接主窗。断线 90 秒后将关闭，请及时复制未发送的草稿。'
    } elseif ($state.busy) {
        $status.Text = '等待 DSH 主窗确认…'
    } elseif ($state.pending -gt 0) {
        $status.Text = '有待审批操作。副窗无审批权限，请转到主窗处理。'
    } elseif ($state.history) {
        $status.Text = '正在查看历史。回到最新消息后可以发送。'
    } elseif ($state.run) {
        $status.Text = '执行中。关闭副窗不会中断任务。'
    } elseif (-not $state.canSend -and -not $state.status) {
        $status.Text = '暂时无法确认会话状态，请刷新或在主窗查看。'
    } elseif (-not $state.status) {
        $status.Text = '已连接主窗  ·  副窗无审批权限，审批请在主窗处理'
        $status.ForeColor = $positive
    }
}
function Update-ViewSelection {
    $state.updating = $true
    try {
        $sessions.SelectedIndex = -1
        for ($i = 0; $i -lt $state.items.Count; $i++) {
            if ($state.items[$i].id -ceq $state.id) { $sessions.SelectedIndex = $i; break }
        }
    } finally { $state.updating = $false }
}
function Invoke-ViewCatalog {
    Send-ViewEvent @{ type='catalog'; query=$query.Text }
}
function Submit-ViewPrompt {
    if (-not $send.Enabled) { return }
    $state.busy = $true
    $state.waiting = $composer.Text
    Update-ViewActions
    Send-ViewEvent @{ type='send'; id=$state.id; text=$state.waiting }
}
function Set-ViewPacket($Packet) {
    switch ($Packet.type) {
        'quit' { $state.ending = $true; $form.Close(); return }
        'placement' { Invoke-ViewPlacement $Packet; return }
        'link' {
            $state.online = [bool]$Packet.online
            if ($state.online) { $state.status = '' }
        }
        'status' {
            $state.status = [string]$Packet.text
            if ($Packet.done) { $state.busy = $false; $state.waiting = $null; Update-ViewSelection }
        }
        'accepted' {
            if ($state.id -ceq $Packet.id -and $composer.Text -ceq $state.waiting) {
                $composer.Clear()
                $state.drafts.Remove($state.id)
            }
            $state.busy = $false
            $state.waiting = $null
            $state.status = '主窗已接收消息，等待任务更新。'
        }
        'session' {
            $changed = $state.id -cne $Packet.id
            if ($changed) {
                if ($state.id) { $state.drafts[$state.id] = $composer.Text }
                $state.id = [string]$Packet.id
                $state.project = [string]$Packet.projectId
                $composer.Text = [string]$state.drafts[$state.id]
                $composer.SelectionStart = $composer.TextLength
                $state.status = ''
                Update-ViewSelection
            }
            $state.run = [bool]$Packet.running
            if ($state.status -eq '主窗已接收消息，等待任务更新。') { $state.status = '' }
            $state.pending = [int]$Packet.pending
            $state.history = [bool]$Packet.history
            $state.earlier = [int]$Packet.earlier
            $state.canSend = [bool]$Packet.canSend
            $title.Text = [string]$Packet.title
            $form.Text = '流眄 · ' + $title.Text
            $tag = '会话'
            if ($state.history) { $tag = '历史' }
            elseif ($state.pending -gt 0) { $tag = '待审批' }
            elseif ($state.run) { $tag = '执行中' }
            $badge.Text = $tag + '  ·  ' + [string]$Packet.model + '  ·  ' + $state.id.Substring([Math]::Max(0,$state.id.Length-8))
            $text = [string]$Packet.body
            if (-not $text) { $text = '暂无可见对话。' }
            if ($changed -or $history.Text -cne $text.Replace([string][char]13,'')) {
                $history.Text = $text
                if ($state.history) { $history.SelectionStart = 0 } else { $history.SelectionStart = $history.TextLength }
                $history.ScrollToCaret()
            }
        }
        'list' {
            $state.updating = $true
            $sessions.BeginUpdate()
            try {
                $sessions.Items.Clear()
                $state.items = @($Packet.items)
                foreach ($item in $state.items) { [void]$sessions.Items.Add($item.title + ' · ' + $item.project) }
                $projects.Items.Clear()
                $state.projects = @($Packet.projects)
                $idx = 0
                foreach ($project in $state.projects) {
                    [void]$projects.Items.Add($project.title)
                    if ($state.project -ceq $project.id) { $idx = $projects.Items.Count - 1 }
                }
                if ($projects.Items.Count) { $projects.SelectedIndex = $idx }
                $previous.Enabled = $Packet.offset -gt 0
                $next.Enabled = [bool]$Packet.next
                $page.Text = [string]([int]$Packet.offset + $sessions.Items.Count) + ' / ' + [string]$Packet.total
            } finally { $sessions.EndUpdate(); $state.updating = $false }
            Update-ViewSelection
        }
    }
    Update-ViewActions
    Publish-ViewState
}
$form.add_Resize({ Update-ViewLayout; Publish-ViewState })
$form.add_Activated({ Publish-ViewState })
$form.add_Deactivate({ Publish-ViewState })
$form.add_LocationChanged({ Publish-ViewState })
$form.add_VisibleChanged({ Publish-ViewState })
$form.add_FormClosed({ $state.ready = $false })
$menu.add_Click({
    $state.sidebar = -not $state.sidebar
    if ($state.sidebar) {
        $menu.Text = '收起项目'
        if ($form.WindowState -eq 'Normal') {
            $workArea = [Windows.Forms.Screen]::FromControl($form).WorkingArea
            $form.Width = [Math]::Min($workArea.Width, $form.Width + (Measure-View 254))
            if ($form.Right -gt $workArea.Right) { $form.Left = $workArea.Right - $form.Width }
        }
        $form.MinimumSize = New-Object Drawing.Size((Measure-View 714),(Measure-View 470))
        Invoke-ViewCatalog
    } else {
        $menu.Text = '展开项目'
        $form.MinimumSize = New-Object Drawing.Size((Measure-View 460),(Measure-View 470))
        if ($form.WindowState -eq 'Normal') { $form.Width -= (Measure-View 254) }
    }
    $side.Visible = $state.sidebar
    Update-ViewLayout
})
$sessions.add_SelectedIndexChanged({
    if ($state.updating -or $state.busy -or $sessions.SelectedIndex -lt 0) { return }
    $item = $state.items[$sessions.SelectedIndex]
    if ($item.id -cne $state.id) { Send-ViewEvent @{ type='select'; id=$item.id } }
})
$projects.add_SelectedIndexChanged({ if (-not $state.updating) { Update-ViewActions } })
$create.add_Click({
    if (-not $create.Enabled) { return }
    $state.busy = $true
    Update-ViewActions
    Send-ViewEvent @{ type='create'; id=$state.id; projectId=$state.projects[$projects.SelectedIndex].id }
})
$toMain.add_Click({
    $state.busy = $true
    Update-ViewActions
    Send-ViewEvent @{ type='main'; id=$state.id }
})
$find.add_Click({ Invoke-ViewCatalog })
$query.add_KeyDown({
    param($sender, $e)
    if ($e.KeyCode -eq 'Enter') { $e.SuppressKeyPress = $true; Invoke-ViewCatalog }
})
$previous.add_Click({ Send-ViewEvent @{ type='catalog'; move='prev' } })
$next.add_Click({ Send-ViewEvent @{ type='catalog'; move='next' } })
$older.add_Click({ Send-ViewEvent @{ type='earlier'; id=$state.id } })
$latest.add_Click({ Send-ViewEvent @{ type='latest'; id=$state.id } })
$reload.add_Click({
    $state.status = ''
    Send-ViewEvent @{ type='refresh'; id=$state.id }
    if ($state.sidebar) { Invoke-ViewCatalog }
})
# An edit replacing a selection can emit separate clear and insert events.
# Publish only the settled draft flag, but check the live text when closing.
$composer.add_TextChanged({ Update-ViewActions; $state.draftChanged = $true })
$composer.add_KeyDown({
    param($sender,$e)
    if ($e.Control -and $e.KeyCode -eq 'Enter') { $e.SuppressKeyPress = $true; Submit-ViewPrompt }
})
$send.add_Click({ Submit-ViewPrompt })
$form.add_FormClosing({
    param($sender,$e)
    # WM_CLOSE from accessibility tools need not be classified UserClosing.
    if ($state.ending -or $e.CloseReason -eq 'WindowsShutDown') { return }
    if ($state.confirming) { $e.Cancel = $true; return }
    if (Test-ViewDraft) {
        $e.Cancel = $true
        $state.confirming = $true
        try {
            Publish-ViewState
            $choice = [Windows.Forms.MessageBox]::Show($form,'此窗口仍有未发送的草稿。关闭将丢弃本窗草稿，已开始的任务将继续。确认关闭？','流眄独立会话','YesNo','Question','Button2')
            if ($choice -eq 'Yes') { $e.Cancel = $false }
        } finally {
            $state.confirming = $false
            if ($e.Cancel) { Publish-ViewState }
        }
    }
})
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 90
$timer.add_Tick({
    if (-not $state.ready -or $state.confirming) { return }
    try {
        for ($i = 0; $i -lt 12 -and $state.read.IsCompleted; $i++) {
            $line = $state.read.GetAwaiter().GetResult()
            if ($null -eq $line -or $line.Length -gt 1048576) { $state.ending = $true; $form.Close(); return }
            $state.read = $reader.ReadLineAsync()
            if ($line.Length) { Set-ViewPacket (ConvertFrom-Json -InputObject $line) }
            if ($state.ending -or -not $state.ready) { return }
        }
        if ($state.draftChanged) {
            $state.draftChanged = $false
            Publish-ViewState
        }
    } catch {
        [Console]::Error.WriteLine('LUMINA_NATIVE event-' + $_.Exception.GetBaseException().HResult.ToString('X8'))
        $state.ending = $true
        $form.Close()
    }
})
$form.add_Shown({
    # The console process starts hidden. Reassert the interactive Form's
    # visibility after the first ShowWindow inherited that startup state.
    $form.Hide()
    $form.Show()
    Send-ViewEvent @{ type='ready'; version='1'; handle=$form.Handle.ToInt64(); visible=$form.Visible }
    if ($state.ending) { return }
    $state.ready = $true
    Publish-ViewState
    $state.read = $reader.ReadLineAsync()
    $timer.Start()
    $form.Activate()
    [void]$composer.Focus()
})
Update-ViewLayout
Update-ViewActions
$stage = 'handshake'
try { [Windows.Forms.Application]::Run($form) }
finally {
    $timer.Stop()
    $timer.Dispose()
    if (-not $state.ending) { Send-ViewEvent @{ type='closed' } }
    $writer.Dispose()
    $reader.Dispose()
    $form.Dispose()
}

