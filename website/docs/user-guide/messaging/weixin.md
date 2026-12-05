---
sidebar_position: 15
title: "Weixin (WeChat)"
description: "Weixin (personal WeChat) moved out of Anakot core into the official weixin plugin, installed by default"
---

# Weixin (WeChat)

Anakot connects to [WeChat](https://weixin.qq.com/) (微信) personal accounts through Tencent's **iLink Bot API**. This is not WeCom (Enterprise WeChat); for that, see the [WeCom adapter](./wecom.md).

The Weixin gateway platform is no longer part of Anakot core. It ships as the official `weixin` plugin in [NousResearch/anakot-official-plugins](https://github.com/NousResearch/anakot-official-plugins/tree/main/weixin), maintained by Nous Research. The plugin repository has the full guide: access policies, media, context tokens and troubleshooting.

## Install

Nothing to do: the `weixin` plugin is installed automatically on every Anakot home. To reinstall it (for example after `anakot plugins remove weixin`):

```bash
anakot plugins install weixin
```

Plugins are installed per profile; use `anakot -p <profile> plugins install weixin` for another profile. Restart the gateway afterwards so it serves the platform.

## Setup

Setup is unchanged. Run `anakot gateway setup`, pick **Weixin**, and scan the QR code with WeChat to log in. The wizard saves the iLink credentials to your `.env`.

Every name stays the same: the `WEIXIN_*` environment variables (`WEIXIN_ACCOUNT_ID`, `WEIXIN_TOKEN`, `WEIXIN_BASE_URL`, `WEIXIN_DM_POLICY`, `WEIXIN_HOME_CHANNEL`, ...), the `platforms.weixin` block in `config.yaml`, the saved accounts under `weixin/accounts/` in your Anakot home, and the `anakot-weixin` toolset.

:::info Upgrading from a release that bundled Weixin
Nothing to do. `anakot update`, or the first start of each profile, installs the plugin from the catalog. Existing credentials, access policies and home channels keep working.
:::
