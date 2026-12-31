import { uploadPhoto } from '../../utils/request'

interface PhotoItem {
  path: string
  token: string
}

Component({
  properties: {
    /** [{ path, token }] 已选照片；token 由组件上传完成后回填 */
    photos: { type: Array, value: [] as PhotoItem[] },
    max: { type: Number, value: 3 },
    tips: { type: String, value: '' },
    disabled: { type: Boolean, value: false },
  },
  data: {
    uploading: false,
  },
  methods: {
    onAdd() {
      if (this.properties.disabled || this.data.uploading) return
      const photos = (this.properties.photos || []) as PhotoItem[]
      const max = Number(this.properties.max) || 3
      const remain = max - photos.length
      if (remain <= 0) return
      wx.showActionSheet({
        itemList: ['拍照', '从相册选择'],
        success: (res) => {
          this.pick(res.tapIndex === 0 ? 'camera' : 'album', remain)
        },
      })
    },

    pick(source: 'camera' | 'album', remain: number) {
      wx.chooseMedia({
        count: remain,
        mediaType: ['image'],
        sourceType: [source],
        sizeType: ['compressed'],
        success: (res) => {
          const paths = (res.tempFiles || []).map((f) => f.tempFilePath)
          this.uploadAll(paths)
        },
      })
    },

    async uploadAll(paths: string[]) {
      if (!paths.length) return
      const base = ((this.properties.photos || []) as PhotoItem[]).slice()
      this.setData({ uploading: true })
      wx.showLoading({ title: '照片上传中', mask: true })
      const added: PhotoItem[] = []
      for (const path of paths) {
        try {
          const token = await uploadPhoto(path)
          added.push({ path, token })
        } catch (e: any) {
          wx.showToast({ title: (e && e.message) || '照片上传失败', icon: 'none' })
        }
      }
      wx.hideLoading()
      this.setData({ uploading: false })
      if (added.length) this.triggerEvent('change', { photos: base.concat(added) })
    },

    onRemove(e: any) {
      if (this.properties.disabled) return
      const index = Number(e.currentTarget.dataset.index)
      const photos = ((this.properties.photos || []) as PhotoItem[]).slice()
      photos.splice(index, 1)
      this.triggerEvent('change', { photos })
    },

    onPreview(e: any) {
      const index = Number(e.currentTarget.dataset.index)
      const photos = (this.properties.photos || []) as PhotoItem[]
      const urls = photos.map((p) => p.path).filter(Boolean)
      if (!urls.length) return
      wx.previewImage({ urls, current: photos[index] ? photos[index].path : urls[0] })
    },
  },
})
