#!/bin/sh
# 为 Linux 交叉编译面板要求的 sing-box（带流量统计接口）：build-core.sh <amd64|arm64|arm> <输出文件>，在仓库根目录跑。
# 由 Makefile 的 release 与 core-dist 调用，版本与编译 tag 经环境变量 SING_BOX_VERSION、SING_BOX_TAGS 传进来，只在 Makefile 里定义一处。
set -eu

arch=$1
out=$2
: "${SING_BOX_VERSION:?}" "${SING_BOX_TAGS:?}"

# go install 在 GOBIN 有值时拒绝交叉编译，所以清掉它，产物落在 $GOPATH/bin 下。用单独的 GOPATH，免得覆盖开发机自己的 sing-box；
# 模块缓存仍用原来的（要在换掉 GOPATH 之前算好），不重复下载。GOARM 只对 arm 有意义，与镜像的 linux/arm/v7 一致。
modcache=$(go env GOMODCACHE)
gopath=$PWD/.tools/core-gopath
GOPATH=$gopath GOMODCACHE=$modcache GOBIN='' GOOS=linux GOARCH=$arch GOARM=7 CGO_ENABLED=0 \
	go install -trimpath -tags "$SING_BOX_TAGS" \
	-ldflags "-s -w -buildid= -X github.com/sagernet/sing-box/constant.Version=$SING_BOX_VERSION" \
	"github.com/sagernet/sing-box/cmd/sing-box@v$SING_BOX_VERSION"

# 目标就是本机平台（如在 linux/amd64 上打 amd64）时 go 把产物直接放在 bin/，交叉编译时放在 bin/linux_<架构>/。
if [ "$(go env GOHOSTOS)/$(go env GOHOSTARCH)" = "linux/$arch" ]; then
	mv "$gopath/bin/sing-box" "$out"
else
	mv "$gopath/bin/linux_$arch/sing-box" "$out"
fi
