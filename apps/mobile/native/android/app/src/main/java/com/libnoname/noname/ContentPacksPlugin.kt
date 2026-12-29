package com.libnoname.noname

import android.app.Activity
import android.content.Intent
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "ContentPacks")
class ContentPacksPlugin : Plugin() {
    private val packs get() = ContentPacks.get(context)
    private val listener: (JSObject) -> Unit = { notifyListeners("state", it) }
    override fun load() { packs.addListener(listener) }
    override fun handleOnDestroy() { packs.removeListener(listener) }

    @PluginMethod fun activate(call: PluginCall) = result(call) { packs.activate() }
    @PluginMethod fun getState(call: PluginCall) = result(call) { packs.status() }
    @PluginMethod fun setSource(call: PluginCall) = result(call) { packs.setSource(call.getString("url") ?: "") }
    @PluginMethod fun download(call: PluginCall) = result(call) {
        val ids = call.getArray("ids") ?: throw IllegalArgumentException("请选择资源包")
        packs.enqueue((0 until ids.length()).map { ids.getString(it) })
    }
    @PluginMethod fun pause(call: PluginCall) = result(call) { packs.pause(call.getString("id") ?: "") }
    @PluginMethod fun remove(call: PluginCall) = result(call) { packs.remove(call.getString("id") ?: "") }

    @PluginMethod fun importFile(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            type = "application/zip"
            addCategory(Intent.CATEGORY_OPENABLE)
        }
        startActivityForResult(call, intent, "importSelected")
    }

    @ActivityCallback fun importSelected(call: PluginCall, activityResult: ActivityResult) = result(call) {
        if (activityResult.resultCode != Activity.RESULT_OK) throw IllegalArgumentException("已取消导入")
        val uri = activityResult.data?.data ?: throw IllegalArgumentException("未选择资源包文件")
        packs.importPack(call.getString("id") ?: "", uri)
        packs.status()
    }

    private fun result(call: PluginCall, action: () -> JSObject) {
        try { call.resolve(action()) } catch (error: Exception) { call.reject(error.message ?: "资源操作失败", error) }
    }
}
