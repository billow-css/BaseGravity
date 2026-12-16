"use strict";
// import: functions share the classic-script application scope.
async function loadModel(file, files = [], options = {}) {
  if (window.studio?.busy && !options.restore) {
    msg("请先完成当前编辑或读取", 2000);
    return;
  }
  const append = options.append ?? window.castScene?.append;
  const wasPOV = player;
  let ticket = ++serial;
  loading = true;
  if ($("ball")) $("ball").textContent = "取消加载";
  msg("正在载入模型和贴图…");
  try {
    const saved = typeof file === "string",
      sourceId = saved ? file : null;
    if (saved) {
      [file, ...files] = await window.modelLibrary.retrieve(file);
      if (ticket !== serial) return;
    }
    async function remember(r, dependencies) {
      if (!window.modelLibrary) return;
      if (saved) window.modelLibrary.updatePreview(sourceId, r);
      const card = saved
        ? await window.modelLibrary.card(sourceId)
        : await window.modelLibrary.remember(file, dependencies, r);
      if (ticket !== serial) return;
      r.assetId = card.id;
      if (r.drive) window.studio.place(r, card, options, wasPOV);
      return r;
    }
    async function character(args, deps) {
      if (window.studio) {
        let [model, r, images] = args;
        if (!saved) r.surface = hybridSurface(model, r, images);
        const card = saved
          ? await window.modelLibrary.card(sourceId)
          : await window.modelLibrary.remember(file, deps, r);
        if (ticket !== serial) return;
        const profile =
          (options.restore ? options.profile : card.profile) || {};
        model.clothRegions = profile.clothRegions || {};
        model.clothMerges = profile.clothMerges || [];
        if (profile.manualParts?.length) {
          ({ model, r } = rebuildBinding(
            model,
            r,
            profile.manualParts,
            images,
          ));
          args[0] = model;
          args[1] = r;
        }
        r.assetId = card.id;
        if (options.edit || card.draft) {
          window.studio.edit({
            model,
            r,
            args,
            title: card.title,
            profile,
            draft: !!card.draft,
            detached: true,
          });
          return r;
        }
        install(...args, append);
        storedModel = args;
        window.studio.place(r, { ...card, profile }, options, wasPOV);
        if (saved) window.modelLibrary.updatePreview(sourceId, r);
        return r;
      }
      install(...args, append);
      storedModel = args;
      return await remember(args[1], deps);
    }
    if (file && /\.(vrm|glb|fbx)$/i.test(file.name)) {
      if (!window.readAsset) throw Error("导入器尚未加载");
      const asset = await window.readAsset(file, files);
      if (ticket !== serial) return;
      const { model, images, missing, avatar } = asset;
      if (!avatar) {
        const prop = window.castScene.addProp(asset);
        await remember(prop, asset.dependencies);
        msg(
          (/\.glb$/i.test(file.name)
            ? "未识别人形骨骼，已作为物件放入"
            : "已放入静态网格") +
            " · 按 Q 编辑或删除" +
            (missing ? " · 部分贴图缺失" : ""),
          3600,
        );
        return prop;
      }
      const args = [model, rig(model), images, missing, file];
      return await character(args, asset.dependencies);
    }
    const model = parsePMX(await file.arrayBuffer(), true);
    const r = rig(model);
    const dependencies = new Set();
    let keys = files.map((f) =>
        pathKey(f.libraryPath || f.webkitRelativePath || f.name),
      ),
      dir = pathKey(file.libraryPath || file.webkitRelativePath || file.name)
        .split("/")
        .slice(0, -1);
    let use = new Set(
        model.mats
          .filter((m) => (m.color[3] > 0.01 || m.expressionLayer) && m.tex >= 0)
          .map((m) => m.tex),
      ),
      missing = 0;
    let images = [];
    for (let i of use) {
      if (ticket !== serial) return;
      let key = pathKey(model.textures[i] || ""),
        path = dir.slice();
      for (let s of key.split("/"))
        if (s === "..") path.pop();
        else if (s && s !== ".") path.push(s);
      let j = keys.indexOf(path.join("/"));
      if (j < 0) j = keys.findIndex((s) => s === key || s.endsWith("/" + key));
      if (j < 0)
        j = keys.findIndex((s) => s.split("/").pop() === key.split("/").pop());
      let url = j >= 0 ? URL.createObjectURL(files[j]) : null;
      if (!url) {
        missing++;
        continue;
      }
      if (file) dependencies.add(files[j]);
      try {
        let img = new Image();
        img.src = url;
        await img.decode();
        const scale = 2048 / Math.max(img.width, img.height);
        if (scale < 1) {
          const map = document.createElement("canvas");
          map.width = Math.max(1, Math.round(img.width * scale));
          map.height = Math.max(1, Math.round(img.height * scale));
          map.getContext("2d").drawImage(img, 0, 0, map.width, map.height);
          images[i] = map;
        } else images[i] = img;
      } catch {
        missing++;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (ticket !== serial) return;
    return await character([model, r, images, missing, file], dependencies);
  } catch (e) {
    if (ticket === serial) {
      msg("载入失败 · " + e.message, sim ? 7000 : 0);
      console.error(e);
    }
  } finally {
    if (ticket === serial) {
      loading = false;
      if ($("ball")) $("ball").textContent = sim?.ball
        ? storedModel
          ? "返回角色"
          : "载入角色"
        : "返回空场景";
    }
  }
}

function choose(list) {
  let files = Array.from(list),
    models = files.filter((f) =>
      (window.readAsset ? /\.(pmx|vrm|glb|fbx)$/i : /\.pmx$/i).test(f.name),
    );
  if (!models.length) {
    msg(
      window.readAsset
        ? "请选择 PMX、VRM、GLB 或 FBX 文件。"
        : "没有找到 PMX，请先解压模型文件。",
      4200,
    );
    return;
  }
  let sel = $("variants");
  sel.hidden = models.length < 2;
  sel.replaceChildren(...models.map((f, i) => new Option(f.name, i)));
  sel.onchange = () => loadModel(models[+sel.value], files);
  if (models.length > 1 && window.readAsset) {
    sel.prepend(new Option("选择模型…", ""));
    sel.value = "";
    sel.onchange = () => {
      if (sel.value !== "") loadModel(models[+sel.value], files);
    };
    if ($("roster")?.getAttribute("aria-expanded") === "false")
      $("roster").click();
    return;
  }
  loadModel(models[0], files);
}
