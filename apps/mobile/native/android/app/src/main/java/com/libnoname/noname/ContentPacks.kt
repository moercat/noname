package com.libnoname.noname

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream

/** Explicit, version-pinned pack installs. Resource reads never start a network request. */
class ContentPacks private constructor(private val context: Context) {
    companion object {
        @Volatile private var instance: ContentPacks? = null
        fun get(context: Context): ContentPacks = instance ?: synchronized(this) {
            instance ?: ContentPacks(context.applicationContext).also { instance = it }
        }
    }

    private val manifest = try {
        context.assets.open("public/resource-packs.json").bufferedReader().use { JSONObject(it.readText()) }
    } catch (_: IOException) { JSONObject() }
    private val packs = manifest.optJSONArray("packs")?.let { items ->
        (0 until items.length()).associate { items.getJSONObject(it).getString("id") to items.getJSONObject(it) }
    }.orEmpty()
    private val root = File(context.filesDir, "content-packs").also { it.mkdirs() }
    private val objects = File(root, "objects").also { it.mkdirs() }
    private val partial = File(root, "partial").also { it.mkdirs() }
    private val stateFile = File(root, "installed.json")
    private val state = try { JSONObject(stateFile.readText()) } catch (_: Exception) { JSONObject() }
    private val installed = state.optJSONObject("installed") ?: JSONObject().also { state.put("installed", it) }
    private val executor = Executors.newSingleThreadExecutor()
    private val jobs = ConcurrentHashMap<String, Job>()
    private val listeners = CopyOnWriteArraySet<(JSObject) -> Unit>()
    private var source: String = if (state.optString("source") == state.optString("defaultSource")) manifest.optString("source")
        else state.optString("source", manifest.optString("source"))
    @Volatile private var activeIds: Set<String> = emptySet()
    @Volatile private var activeFiles: Map<String, String> = emptyMap()
    @Volatile private var activeDirectories: Map<String, List<AssetEntry>> = emptyMap()
    private val knownDirectories by lazy {
        val directories = mutableSetOf<String>()
        packs.values.forEach { definition ->
            definition.getJSONObject("files").keys().forEach { path ->
                val parts = path.split('/')
                for (i in 0 until parts.size) directories.add(parts.take(i).joinToString("/"))
            }
        }
        directories
    }

    private class Job {
        val stopped = AtomicBoolean(false)
        @Volatile var status = "queued"
        @Volatile var received = 0L
        @Volatile var error = ""
        @Volatile var connection: HttpURLConnection? = null
    }

    fun addListener(listener: (JSObject) -> Unit) { listeners.add(listener) }
    fun removeListener(listener: (JSObject) -> Unit) { listeners.remove(listener) }

    private fun pack(id: String) = packs[id] ?: throw IllegalArgumentException("找不到资源包：$id")
    private fun revision(pack: JSONObject) = pack.optString("sha256", "bundled")
    private fun isInstalled(pack: JSONObject) = pack.optBoolean("bundled") || installed.optString(pack.getString("id")) == revision(pack)

    @Synchronized fun activate(): JSObject {
        val valid = mutableSetOf<String>()
        fun include(id: String): Boolean {
            if (id in valid) return true
            val definition = pack(id)
            if (!isInstalled(definition)) return false
            val dependencies = definition.getJSONArray("requires")
            for (i in 0 until dependencies.length()) if (!include(dependencies.getString(i))) return false
            val files = definition.getJSONObject("files")
            if (!definition.optBoolean("bundled") && files.keys().asSequence().any { path ->
                val info = files.getJSONObject(path)
                val file = File(objects, info.getString("sha256"))
                !file.isFile || file.length() != info.getLong("size")
            }) {
                installed.remove(id)
                return false
            }
            valid.add(id)
            return true
        }
        packs.keys.forEach { include(it) }
        val paths = mutableMapOf<String, String>()
        valid.forEach { id ->
            val files = pack(id).getJSONObject("files")
            files.keys().forEach { path -> paths[path] = files.getJSONObject(path).getString("sha256") }
        }
        val directories = mutableMapOf<String, MutableMap<String, Boolean>>()
        paths.keys.forEach { path ->
            val parts = path.split('/')
            for (i in parts.indices) directories.getOrPut(parts.take(i).joinToString("/")) { mutableMapOf() }[parts[i]] = i < parts.lastIndex
        }
        activeIds = valid
        activeFiles = paths
        activeDirectories = directories.mapValues { (_, value) -> value.map { AssetEntry(it.key, it.value) } }
        // Keep objects while download/import workers can still be using them.
        if (jobs.values.none { it.status in listOf("running", "queued", "verifying", "installing") }) {
            val retained = paths.values.toSet()
            objects.listFiles().orEmpty().filter { it.name !in retained }.forEach { it.delete() }
        }
        persist()
        return status()
    }

    fun open(path: String): InputStream? = activeFiles[path]?.let { hash ->
        try { File(objects, hash).inputStream() } catch (_: IOException) { null }
    }
    fun type(path: String): EntryType = when {
        activeFiles.containsKey(path) -> EntryType.FILE
        activeDirectories.containsKey(path) || path in knownDirectories -> EntryType.DIRECTORY
        else -> EntryType.NONE
    }
    fun list(path: String) = activeDirectories[path].orEmpty()

    @Synchronized fun status(): JSObject {
        val entries = JSArray()
        packs.values.forEach { definition ->
            val id = definition.getString("id")
            val job = jobs[id]
            val present = isInstalled(definition)
            val item = JSObject()
            for (key in listOf("id", "name", "category", "kind", "key", "bundled", "requires", "size", "downloadSize")) {
                if (definition.has(key)) item.put(key, definition.get(key))
            }
            val archive = definition.optString("sha256")
            val diskBytes = if (archive.isNotEmpty()) File(partial, "$archive.part").length() else 0L
            val received = if (job?.status == "failed") diskBytes else job?.received ?: diskBytes
            val phase = when {
                present -> if (id in activeIds) "installed" else "restart"
                id in activeIds -> "removed"
                job?.status in listOf("queued", "running", "paused", "verifying", "installing", "failed") -> job!!.status
                received > 0 -> "paused"
                else -> "available"
            }
            item.put("status", phase).put("received", received).put("error", job?.error ?: "")
                .put("active", id in activeIds).put("installed", present)
            entries.put(item)
        }
        return JSObject().put("enabled", packs.isNotEmpty()).put("source", source).put("release", manifest.optString("release"))
            .put("revision", manifest.optString("revision")).put("packs", entries)
            .put("restartRequired", packs.keys.any { isInstalled(pack(it)) != (it in activeIds) })
    }

    @Synchronized fun setSource(value: String): JSObject {
        val uri = Uri.parse(value.trim().trimEnd('/') + "/")
        val host = uri.host ?: throw IllegalArgumentException("请输入完整下载源地址")
        val octets = host.split('.').mapNotNull { it.toIntOrNull()?.takeIf { value -> value in 0..255 } }
        val local = host == "localhost" || (octets.size == 4 && (octets[0] == 127 || octets[0] == 10 || (octets[0] == 192 && octets[1] == 168) || (octets[0] == 172 && octets[1] in 16..31)))
        if ((uri.scheme != "https" && !(uri.scheme == "http" && local)) || uri.userInfo != null || uri.query != null || uri.fragment != null) {
            throw IllegalArgumentException("下载源须为 HTTPS，局域网调试可使用 HTTP")
        }
        if (jobs.values.any { it.status in listOf("queued", "running", "verifying", "installing") }) throw IOException("请暂停下载后再切换下载源")
        source = uri.toString()
        persist()
        return status()
    }

    @Synchronized fun enqueue(ids: List<String>): JSObject {
        val requested = linkedSetOf<String>()
        val visiting = mutableSetOf<String>()
        fun include(id: String) {
            if (id in requested) return
            if (!visiting.add(id)) throw IllegalArgumentException("资源包依赖存在循环")
            val dependencies = pack(id).getJSONArray("requires")
            for (i in 0 until dependencies.length()) include(dependencies.getString(i))
            visiting.remove(id)
            requested.add(id)
        }
        ids.forEach { include(it) }
        if (source.isBlank() && requested.any { !isInstalled(pack(it)) && pack(it).has("archive") }) {
            throw IOException("尚未配置资源下载源。请设置已发布的下载站地址，或离线导入对应 ZIP 文件。")
        }
        requested.forEach { id ->
            val definition = pack(id)
            if (isInstalled(definition)) return@forEach
            if (jobs[id]?.status in listOf("queued", "running", "verifying", "installing")) return@forEach
            val job = Job()
            jobs[id] = job
            val address = source
            executor.execute { perform(id, job) { download(definition, job, address) } }
        }
        emit()
        return status()
    }

    @Synchronized fun pause(id: String): JSObject {
        pack(id)
        val job = jobs[id]
        if (job?.status in listOf("queued", "running")) {
            job!!.stopped.set(true)
            job.status = "paused"
            job.connection?.disconnect()
        }
        emit()
        return status()
    }

    @Synchronized fun remove(id: String): JSObject {
        if (pack(id).optBoolean("bundled")) throw IOException("基础资源随安装包提供")
        if (jobs[id]?.status in listOf("queued", "running", "verifying", "installing")) throw IOException("请先暂停该资源包")
        val dependents = packs.values.filter { definition ->
            isInstalled(definition) && (0 until definition.getJSONArray("requires").length()).any { definition.getJSONArray("requires").getString(it) == id }
        }
        if (dependents.isNotEmpty()) throw IOException("请先移除依赖此包的内容：${dependents.joinToString { it.getString("name") }}")
        installed.remove(id)
        jobs.remove(id)
        val sha = pack(id).optString("sha256")
        if (sha.isNotEmpty()) File(partial, "$sha.part").delete()
        persist()
        emit()
        return status()
    }

    @Synchronized fun importPack(id: String, uri: Uri) {
        val definition = pack(id)
        if (definition.optBoolean("bundled")) throw IOException("此资源已包含在基础安装包")
        if (jobs[id]?.status in listOf("queued", "running", "verifying", "installing")) throw IOException("资源包正在处理")
        val job = Job()
        jobs[id] = job
        executor.execute {
            perform(id, job) {
                val target = File(partial, "${definition.getString("sha256")}.import")
                try {
                    context.contentResolver.openInputStream(uri)!!.use { input ->
                        target.outputStream().use { output ->
                            val buffer = ByteArray(65536)
                            var received = 0L
                            while (true) {
                                val count = input.read(buffer)
                                if (count == -1) break
                                received += count
                                if (received > definition.getLong("downloadSize")) throw IOException("所选文件大小不符")
                                output.write(buffer, 0, count)
                                job.received = received
                            }
                        }
                    }
                    target
                } catch (error: Exception) { target.delete(); throw error }
            }
        }
        emit()
    }

    private fun perform(id: String, job: Job, getArchive: () -> File) {
        if (job.stopped.get()) return
        try {
            job.status = "running"
            emit()
            val definition = pack(id)
            if (definition.getJSONObject("files").length() == 0) {
                finish(id, job)
                return
            }
            val archive = getArchive()
            if (job.stopped.get()) return
            job.status = "verifying"
            emit()
            if (archive.length() != definition.getLong("downloadSize") || hash(archive) != definition.getString("sha256")) {
                archive.delete()
                throw IOException("资源包校验失败，请重试或重新选择对应文件")
            }
            job.status = "installing"
            emit()
            extract(definition, archive)
            finish(id, job)
            archive.delete()
        } catch (error: Exception) {
            if (job.stopped.get()) job.status = "paused"
            else { job.status = "failed"; job.error = error.message ?: "下载失败，请重试" }
            emit()
        } finally { job.connection?.disconnect(); job.connection = null }
    }

    @Synchronized private fun finish(id: String, job: Job) {
        val previous = installed.opt(id)
        installed.put(id, revision(pack(id)))
        try { persist() } catch (error: Exception) {
            if (previous == null) installed.remove(id) else installed.put(id, previous)
            throw error
        }
        job.status = "restart"
        emit()
    }

    private fun download(definition: JSONObject, job: Job, base: String): File {
        val file = File(partial, "${definition.getString("sha256")}.part")
        val expected = definition.getLong("downloadSize")
        if (file.length() == expected) return file
        if (file.length() > expected) file.delete()
        val start = file.length()
        var address = URL(URL(base), definition.getString("archive"))
        for (redirect in 0..5) {
            if (job.stopped.get()) throw IOException("已暂停")
            if (address.protocol !in listOf("https", "http") || (address.protocol == "http" && !base.startsWith("http://"))) throw IOException("下载地址无效")
            val connection = address.openConnection() as HttpURLConnection
            job.connection = connection
            connection.connectTimeout = 15000
            connection.readTimeout = 20000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept-Encoding", "identity")
            connection.setRequestProperty("User-Agent", "Noname-ContentPacks/1")
            if (start > 0) connection.setRequestProperty("Range", "bytes=$start-")
            val code = connection.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = connection.getHeaderField("Location") ?: throw IOException("下载重定向无效")
                address = URL(address, location)
                connection.disconnect()
                continue
            }
            if (code != 200 && code != 206) throw IOException("下载服务返回 HTTP $code")
            val append = code == 206 && start > 0
            if (code == 206 && !connection.getHeaderField("Content-Range").orEmpty().startsWith("bytes $start-")) throw IOException("续传位置不正确")
            var received = if (append) start else 0L
            var last = 0L
            connection.inputStream.use { input ->
                java.io.FileOutputStream(file, append).use { output ->
                    val buffer = ByteArray(65536)
                    while (true) {
                        if (job.stopped.get()) throw IOException("已暂停")
                        val count = input.read(buffer)
                        if (count == -1) break
                        received += count
                        if (received > expected) throw IOException("资源包超过清单大小")
                        output.write(buffer, 0, count)
                        job.received = received
                        val now = SystemClock.elapsedRealtime()
                        if (now - last > 400) { emit(); last = now }
                    }
                    output.fd.sync()
                }
            }
            if (received != expected) throw IOException("下载中断，可点击继续下载")
            return file
        }
        throw IOException("下载重定向次数过多")
    }

    private fun extract(definition: JSONObject, archive: File) {
        val files = definition.getJSONObject("files")
        val seen = mutableSetOf<String>()
        ZipInputStream(archive.inputStream().buffered()).use { input ->
            while (true) {
                val entry = input.nextEntry ?: break
                val name = entry.name
                if (entry.isDirectory || !files.has(name) || !seen.add(name)) throw IOException("资源包文件清单不符")
                val info = files.getJSONObject(name)
                val digest = MessageDigest.getInstance("SHA-256")
                val temporary = File(objects, "${info.getString("sha256")}.part")
                try {
                    var size = 0L
                    temporary.outputStream().use { output ->
                        val buffer = ByteArray(65536)
                        while (true) {
                            val count = input.read(buffer)
                            if (count == -1) break
                            size += count
                            if (size > info.getLong("size")) throw IOException("解压文件超过清单大小")
                            digest.update(buffer, 0, count)
                            output.write(buffer, 0, count)
                        }
                        output.fd.sync()
                    }
                    if (size != info.getLong("size") || hex(digest.digest()) != info.getString("sha256")) throw IOException("文件校验失败：$name")
                    val target = File(objects, info.getString("sha256"))
                    if (!temporary.renameTo(target)) throw IOException("资源安装失败，请检查存储空间")
                } finally { temporary.delete() }
                input.closeEntry()
            }
        }
        if (seen.size != files.length()) throw IOException("资源包缺少文件")
    }

    @Synchronized private fun persist() {
        state.put("source", source)
        state.put("defaultSource", manifest.optString("source"))
        val temporary = File(root, "installed.json.tmp")
        temporary.outputStream().use { output -> output.write(state.toString().toByteArray()); output.fd.sync() }
        if (!temporary.renameTo(stateFile)) throw IOException("无法保存资源安装状态")
    }

    private fun emit() { listeners.forEach { try { it(status()) } catch (_: Exception) {} } }
    private fun hash(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(65536)
            while (true) { val count = input.read(buffer); if (count == -1) break; digest.update(buffer, 0, count) }
        }
        return hex(digest.digest())
    }
    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
}
