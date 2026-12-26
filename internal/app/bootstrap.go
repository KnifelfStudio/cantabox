package app

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"strconv"

	"github.com/KnifelfStudio/cantabox/internal/auth"
	"github.com/KnifelfStudio/cantabox/internal/route"
	"github.com/KnifelfStudio/cantabox/internal/settings"
	"github.com/KnifelfStudio/cantabox/internal/store"
)

// settingPanelPath 是 settings 里的面板路径键：首次启动写入 defaultPanelPath，设置页的规则归 settings 包。
const settingPanelPath = settings.KeyPanelPath

// defaultPanelPath 是固定的初始面板路径（不再随机：好记，丢了也不用找回）。
// 已有数据库里存着的路径不变。
const defaultPanelPath = "cantabox"

// ensurePanelPath 返回面板路径段。库里还没有它就是首次启动：写入 defaultPanelPath，以及只给新装的缺省值。
func ensurePanelPath(ctx context.Context, settings *store.Settings) (string, error) {
	path, err := settings.Get(ctx, settingPanelPath)
	if err == nil {
		return path, nil
	}
	if !errors.Is(err, store.ErrNotFound) {
		return "", err
	}
	// 新装默认禁止代理用户访问服务器的内网与本机；升级上来的库不改行为，由路由页提示。
	// 先于面板路径写：中途失败时下次启动仍算首次，防护不会漏掉。
	if err := settings.Set(ctx, route.SettingBlockPrivate, "1"); err != nil {
		return "", err
	}
	path = defaultPanelPath
	if err := settings.Set(ctx, settingPanelPath, path); err != nil {
		return "", err
	}
	return path, nil
}

// panelListen 决定面板监听的地址与端口：显式指定的监听地址（-listen、PANEL_LISTEN，locked 为 true）原样用，
// 端口也取自它；没指定就监听所有地址，端口取设置里的面板端口（值写坏了报错，见 settings.Load）。
func panelListen(ctx context.Context, kv *store.Settings, explicit string) (addr string, port int, locked bool, err error) {
	if explicit != "" {
		port, err = listenPort(explicit)
		return explicit, port, true, err
	}
	v, err := settings.Load(ctx, kv)
	if err != nil {
		return "", 0, false, err
	}
	return net.JoinHostPort("0.0.0.0", strconv.Itoa(v.Port)), v.Port, false, nil
}

// bootstrap 保证面板路径和初始管理员都存在，返回面板路径。
// 初始管理员只在这一次被创建，凭据（含明文密码）只在此刻写进日志一次。
func bootstrap(ctx context.Context, settings *store.Settings, svc *auth.Service, log *slog.Logger) (string, error) {
	path, err := ensurePanelPath(ctx, settings)
	if err != nil {
		return "", fmt.Errorf("panel path: %w", err)
	}
	creds, err := svc.EnsureAdmin(ctx)
	if err != nil {
		return "", fmt.Errorf("initial admin: %w", err)
	}
	if creds != nil {
		log.Info("initial admin created with the fixed default credentials; change the password after signing in",
			"panel_path", "/"+path+"/", "username", creds.Username, "password", creds.Password)
	}
	return path, nil
}
