import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private weak var mainVC: MainViewController?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let win = UIWindow(windowScene: windowScene)
        let vc = MainViewController()
        mainVC = vc
        win.rootViewController = vc
        win.makeKeyAndVisible()
        window = win
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        mainVC?.handleAppDidBecomeActive()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        mainVC?.handleAppWillResignActive()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        mainVC?.handleAppDidEnterBackground()
    }
}
