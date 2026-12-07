import type { UIStrings } from "../types";

export default {
  nav: {
    home: "首页",
    posts: "文章",
    categories: "分类",
    tags: "标签",
    about: "关于",
    archives: "归档",
    search: "搜索",
  },
  post: {
    publishedAt: "发布于",
    updatedAt: "更新于",
    sharePostIntro: "分享本文：",
    sharePostOn: "分享到 {{platform}}",
    sharePostViaEmail: "通过邮件分享本文",
    tagLabel: "标签",
    backToTop: "返回顶部",
    tableOfContents: "目录",
    goBack: "返回",
    editPage: "编辑此页",
    previousPost: "上一篇",
    nextPost: "下一篇",
  },
  pagination: {
    prev: "上一页",
    next: "下一页",
    page: "第",
  },
  home: {
    socialLinks: "社交链接",
    featured: "精选文章",
    recentPosts: "最新文章",
    allPosts: "全部文章",
  },
  footer: {
    copyright: "版权所有",
    allRightsReserved: "保留所有权利。",
  },
  pages: {
    tagTitle: "标签",
    tagDesc: "该标签下的全部技术文章",

    tagsTitle: "标签",
    tagsDesc: "文章中使用的全部技术标签。",

    categoryTitle: "分类",
    categoryDesc: "该分类下的全部技术文章：",

    categoriesTitle: "文章分类",
    categoriesDesc: "按技术领域浏览全部文章。",
    allCategories: "全部分类",

    postsTitle: "文章",
    postsDesc: "全部技术笔记与架构实践。",

    archivesTitle: "归档",
    archivesDesc: "按年份归档的全部文章。",

    searchTitle: "搜索",
    searchDesc: "搜索全站文章...",
  },
  a11y: {
    skipToContent: "跳到正文",
    skipTableOfContents: "跳过目录",
    openMenu: "打开菜单",
    closeMenu: "关闭菜单",
    toggleTheme: "切换主题",
    searchPlaceholder: "搜索文章...",
    noResults: "未找到相关结果",
    goToPreviousPage: "上一页",
    goToNextPage: "下一页",
  },
  notFound: {
    title: "404 页面未找到",
    message: "抱歉，您访问的页面不存在",
    goHome: "返回首页",
  },
} satisfies UIStrings;
