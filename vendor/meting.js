/**
 * Meting music framework - Node.js version (重构版本)
 * https://i-meto.com
 * https://github.com/metowolf/Meting
 *
 * Copyright 2019, METO Sheel <i@i-meto.com>
 * Released under the MIT license
 */

import { URLSearchParams } from 'url';
import ProviderFactory from './providers/index.js';

class Meting {
  constructor(server = 'netease') {
    this.VERSION = '1.6.2'; // 在构建时由 rollup 替换为实际版本号
    this.raw = null;
    this.info = null;
    this.error = null;
    this.status = null;
    this.temp = {};

    this.server = null;
    this.provider = null;
    this.isFormat = false;
    this.header = {};

    this.site(server);
  }

  // 设置音乐平台
  site(server) {
    if (!ProviderFactory.isSupported(server)) {
      server = 'netease'; // 默认使用网易云音乐
    }

    this.server = server;
    this.provider = ProviderFactory.create(server, this);
    this.header = this.provider.getHeaders();

    return this;
  }

  // 设置 Cookie
  cookie(cookie) {
    this.header['Cookie'] = cookie;
    return this;
  }

  // 设置数据格式化
  format(format = true) {
    this.isFormat = format;
    return this;
  }

  // 执行 API 请求的主方法
  async _exec(api) {
    // 让 Provider 自己处理完整的请求流程
    return await this.provider.executeRequest(api, this);
  }

  async _curl(){ throw Error("Use secured transport"); }

  // ========== 公共 API 方法 ==========

  // 搜索功能
  async search(keyword, option = {}) {
    const api = this.provider.search(keyword, option);
    return await this._exec(api);
  }

  // 获取歌曲详情
  async song(id) {
    const api = this.provider.song(id);
    return await this._exec(api);
  }

  // 获取专辑信息
  async album(id) {
    const api = this.provider.album(id);
    return await this._exec(api);
  }

  // 获取艺术家作品
  async artist(id, limit = 50) {
    const api = this.provider.artist(id, limit);
    return await this._exec(api);
  }

  // 获取播放列表
  async playlist(id) {
    const api = this.provider.playlist(id);
    return await this._exec(api);
  }

  // 获取音频播放链接
  async url(id, br = 320) {
    this.temp.br = br;
    const api = this.provider.url(id, br);
    return await this._exec(api);
  }

  // 获取歌词
  async lyric(id) {
    const api = this.provider.lyric(id);
    return await this._exec(api);
  }

  // 获取封面图片
  async pic(id, size = 300) {
    return await this.provider.pic(id, size);
  }

  // ========== 静态方法 ==========

  // 获取支持的平台列表
  static getSupportedPlatforms() {
    return ProviderFactory.getSupportedPlatforms();
  }

  // 检查平台是否支持
  static isSupported(platform) {
    return ProviderFactory.isSupported(platform);
  }
}

export default Meting;
